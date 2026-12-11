import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  EVENT_ONLY_FIELDS,
  TODO_ONLY_FIELDS,
  timeRangeError,
  type ArchiveQuery,
  type CreateTaskInput,
  type CreateTodoInput,
  type DayTasksQuery,
  type Page,
  type TaskDto,
  type TaskQuery,
  type UpdateTaskInput,
} from '@todo/shared';
import { EventsGateway } from '../events/events.gateway';
import { PrismaService } from '../prisma/prisma.service';
import { taskInclude, toTaskDto } from './task.mapper';

const MINUTE_MS = 60 * 1000;

function reminderRows(startAt: Date, offsets: number[]) {
  return offsets.map((offsetMinutes) => ({
    offsetMinutes,
    remindAt: new Date(startAt.getTime() - offsetMinutes * MINUTE_MS),
  }));
}

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsGateway,
  ) {}

  async list(userId: string, query: TaskQuery): Promise<TaskDto[]> {
    const and: Prisma.TaskWhereInput[] = [{ userId, deletedAt: null }];

    if (query.kind) and.push({ kind: query.kind });
    if (query.completed !== undefined) {
      and.push({ completedAt: query.completed ? { not: null } : null });
    }
    if (query.completedAfter) {
      and.push({ OR: [{ completedAt: null }, { completedAt: { gte: query.completedAfter } }] });
    }
    if (query.categoryId) and.push({ categoryId: query.categoryId });
    if (query.tagId) and.push({ tags: { some: { tagId: query.tagId } } });
    if (query.goalId) and.push({ goalId: query.goalId });

    // 캘린더 범위 조회: 기간이 [from, to]와 겹치거나, 시작/마감 시각이 범위 안에 있는 일정
    if (query.from && query.to) {
      const { from, to } = query;
      and.push({
        OR: [
          { startAt: { lte: to }, endAt: { gte: from } },
          { startAt: { gte: from, lte: to }, endAt: null },
          { dueAt: { gte: from, lte: to } },
        ],
      });
    }

    const tasks = await this.prisma.task.findMany({
      where: { AND: and },
      include: taskInclude,
      orderBy: [
        { startAt: { sort: 'asc', nulls: 'last' } },
        { dueAt: { sort: 'asc', nulls: 'last' } },
        { createdAt: 'asc' },
      ],
    });
    return tasks.map(toTaskDto);
  }

  /** 하루 회고용: 그날과 겹치는 일정, 그날 마감인 할 일, 그날 완료한 할 일 */
  async day(userId: string, { from, to }: DayTasksQuery): Promise<TaskDto[]> {
    const tasks = await this.prisma.task.findMany({
      where: {
        userId,
        deletedAt: null,
        OR: [
          { kind: 'EVENT', startAt: { lte: to }, endAt: { gte: from } },
          { kind: 'EVENT', startAt: { gte: from, lte: to }, endAt: null },
          { kind: 'TODO', dueAt: { gte: from, lte: to } },
          { kind: 'TODO', completedAt: { gte: from, lte: to } },
        ],
      },
      include: taskInclude,
      orderBy: [{ startAt: { sort: 'asc', nulls: 'last' } }, { completedAt: 'asc' }, { createdAt: 'asc' }],
    });
    return tasks.map(toTaskDto);
  }

  /** 보관함: `before` 이전에 완료한 할일을 최근 완료 순으로 페이지 단위로 준다. */
  async archive(userId: string, query: ArchiveQuery): Promise<Page<TaskDto>> {
    const where: Prisma.TaskWhereInput = {
      userId,
      kind: 'TODO',
      deletedAt: null,
      completedAt: { lt: query.before },
    };
    if (query.q) {
      where.OR = [
        { title: { contains: query.q, mode: 'insensitive' } },
        { memo: { contains: query.q, mode: 'insensitive' } },
      ];
    }

    const rows = await this.prisma.task.findMany({
      where,
      include: taskInclude,
      orderBy: [{ completedAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > query.limit;
    const items = rows.slice(0, query.limit).map(toTaskDto);
    return { items, nextCursor: hasMore ? items[items.length - 1]!.id : null };
  }

  async get(userId: string, id: string): Promise<TaskDto> {
    return toTaskDto(await this.findOwned(userId, id));
  }

  async create(userId: string, input: CreateTaskInput): Promise<TaskDto> {
    const data = await this.buildCreateData(userId, input);
    const task = await this.prisma.task.create({ data, include: taskInclude });
    this.events.emit(userId, 'tasks.changed');
    return toTaskDto(task);
  }

  /** 할 일 여러 개를 한 트랜잭션으로 만든다. (예: 1강~20강을 날짜별로) */
  async bulkCreateTodos(userId: string, items: CreateTodoInput[]): Promise<TaskDto[]> {
    const data = [];
    for (const item of items) data.push(await this.buildCreateData(userId, item));
    const tasks = await this.prisma.$transaction(
      data.map((d) => this.prisma.task.create({ data: d, include: taskInclude })),
    );
    this.events.emit(userId, 'tasks.changed');
    return tasks.map(toTaskDto);
  }

  private async buildCreateData(
    userId: string,
    input: CreateTaskInput,
  ): Promise<Prisma.TaskUncheckedCreateInput> {
    await this.assertLabelsOwned(userId, input.categoryId, input.tagIds);
    const tags = input.tagIds ? { create: input.tagIds.map((tagId) => ({ tagId })) } : undefined;

    if (input.kind === 'EVENT') {
      const { tagIds: _tags, reminders, ...fields } = input;
      return {
        ...fields,
        userId,
        tags,
        reminders: reminders?.length ? { create: reminderRows(fields.startAt, reminders) } : undefined,
      };
    }
    const { tagIds: _tags, completed, goalId, milestoneId, ...fields } = input;
    const link = await this.resolveGoalLink(userId, goalId, milestoneId);
    return { ...fields, ...link, userId, tags, completedAt: completed ? new Date() : null };
  }

  async update(userId: string, id: string, input: UpdateTaskInput): Promise<TaskDto> {
    const existing = await this.findOwned(userId, id);

    // 종류에 없는 필드는 거절 (예: 할일에 시작 시각, 일정에 완료 체크)
    const forbidden = existing.kind === 'EVENT' ? TODO_ONLY_FIELDS : EVENT_ONLY_FIELDS;
    const invalid = forbidden.filter((key) => input[key] !== undefined);
    if (invalid.length) {
      throw new BadRequestException(`${invalid.join(', ')} not allowed for ${existing.kind}`);
    }

    const { completed, tagIds, categoryId, reminders, goalId, milestoneId, ...fields } = input;
    await this.assertLabelsOwned(userId, categoryId, tagIds);

    const startAt = fields.startAt ?? existing.startAt;
    const endAt = fields.endAt !== undefined ? fields.endAt : existing.endAt;
    const error = timeRangeError(startAt, endAt);
    if (error) throw new BadRequestException(error);

    const data: Prisma.TaskUpdateInput = { ...fields };
    if (completed !== undefined) {
      // 이미 완료된 할일을 다시 완료 처리해도 최초 완료 시각을 유지한다.
      data.completedAt = completed ? (existing.completedAt ?? new Date()) : null;
    }
    if (categoryId !== undefined) {
      data.category = categoryId ? { connect: { id: categoryId } } : { disconnect: true };
    }
    if (tagIds !== undefined) {
      data.tags = { deleteMany: {}, create: tagIds.map((tagId) => ({ tagId })) };
    }
    if (goalId !== undefined || milestoneId !== undefined) {
      const link = await this.resolveGoalLink(userId, goalId, milestoneId);
      if (link.goalId !== undefined) {
        data.goal = link.goalId ? { connect: { id: link.goalId } } : { disconnect: true };
      }
      // 목표를 바꾸거나 빼면, 이전 목표의 세부목표에서도 빠진다.
      const goalChanged = link.goalId !== undefined && link.goalId !== existing.goalId;
      const nextMilestone = link.milestoneId !== undefined ? link.milestoneId : goalChanged ? null : undefined;
      if (nextMilestone !== undefined) {
        data.milestone = nextMilestone ? { connect: { id: nextMilestone } } : { disconnect: true };
      }
    }

    // 알림을 바꾸거나 일정이 옮겨지면 알림 시각을 다시 계산한다.
    const moved = startAt?.getTime() !== existing.startAt?.getTime();
    if (startAt && (reminders !== undefined || moved)) {
      const offsets = reminders ?? existing.reminders.map((r) => r.offsetMinutes ?? 0);
      data.reminders = { deleteMany: {}, create: reminderRows(startAt, offsets) };
    }

    const task = await this.prisma.task.update({
      where: { id: existing.id },
      data,
      include: taskInclude,
    });
    this.events.emit(userId, 'tasks.changed');
    return toTaskDto(task);
  }

  async remove(userId: string, id: string): Promise<void> {
    // 다른 기기가 삭제 사실을 알 수 있도록 소프트 삭제
    const { count } = await this.prisma.task.updateMany({
      where: { id, userId, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    if (count === 0) throw new NotFoundException('Task not found');
    this.events.emit(userId, 'tasks.changed');
  }

  private async findOwned(userId: string, id: string) {
    const task = await this.prisma.task.findFirst({
      where: { id, userId, deletedAt: null },
      include: taskInclude,
    });
    if (!task) throw new NotFoundException('Task not found');
    return task;
  }

/**
   * 할 일의 목표·세부목표 연결을 정한다. 세부목표를 주면 목표는 그 세부목표의 목표로 맞춘다.
   * undefined는 "바꾸지 않음", null은 "연결 해제".
   */
  private async resolveGoalLink(
    userId: string,
    goalId: string | null | undefined,
    milestoneId: string | null | undefined,
  ): Promise<{ goalId?: string | null; milestoneId?: string | null }> {
    if (milestoneId) {
      const m = await this.prisma.milestone.findFirst({
        where: { id: milestoneId, userId, deletedAt: null, goal: { deletedAt: null } },
        select: { goalId: true },
      });
      if (!m) throw new BadRequestException('Unknown milestoneId');
      return { goalId: m.goalId, milestoneId };
    }
    if (goalId) {
      const goal = await this.prisma.goal.findFirst({
        where: { id: goalId, userId, deletedAt: null },
        select: { id: true },
      });
      if (!goal) throw new BadRequestException('Unknown goalId');
    }
    return { goalId, milestoneId };
  }

  /** 다른 사용자의(또는 삭제된) 카테고리·태그를 연결하지 못하게 막는다. */
  private async assertLabelsOwned(
    userId: string,
    categoryId: string | null | undefined,
    tagIds: string[] | undefined,
  ) {
    if (categoryId) {
      const category = await this.prisma.category.findFirst({
        where: { id: categoryId, userId, deletedAt: null },
        select: { id: true },
      });
      if (!category) throw new BadRequestException('Unknown categoryId');
    }
    if (tagIds?.length) {
      const count = await this.prisma.tag.count({
        where: { id: { in: tagIds }, userId, deletedAt: null },
      });
      if (count !== tagIds.length) throw new BadRequestException('Unknown tagIds');
    }
  }
}
