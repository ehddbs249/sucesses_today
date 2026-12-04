import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  reminderAnchor,
  timeRangeError,
  type ArchiveQuery,
  type CreateTaskInput,
  type Page,
  type TaskDto,
  type TaskQuery,
  type UpdateTaskInput,
} from '@todo/shared';
import { EventsGateway } from '../events/events.gateway';
import { PrismaService } from '../prisma/prisma.service';
import { taskInclude, toTaskDto } from './task.mapper';

const MINUTE_MS = 60 * 1000;

function reminderRows(anchor: Date, offsets: number[]) {
  return offsets.map((offsetMinutes) => ({
    offsetMinutes,
    remindAt: new Date(anchor.getTime() - offsetMinutes * MINUTE_MS),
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

    if (query.completed !== undefined) {
      and.push({ completedAt: query.completed ? { not: null } : null });
    }
    if (query.completedAfter) {
      and.push({ OR: [{ completedAt: null }, { completedAt: { gte: query.completedAfter } }] });
    }
    if (query.categoryId) and.push({ categoryId: query.categoryId });
    if (query.tagId) and.push({ tags: { some: { tagId: query.tagId } } });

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
      orderBy: [{ startAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
    });
    return tasks.map(toTaskDto);
  }

  /** 보관함: `before` 이전에 완료한 할일을 최근 완료 순으로 페이지 단위로 준다. */
  async archive(userId: string, query: ArchiveQuery): Promise<Page<TaskDto>> {
    const where: Prisma.TaskWhereInput = {
      userId,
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
    const { completed, tagIds, reminders, ...fields } = input;
    await this.assertLabelsOwned(userId, fields.categoryId, tagIds);

    const anchor = reminderAnchor(fields);
    if (reminders?.length && !anchor) {
      throw new BadRequestException('reminders require startAt or dueAt');
    }

    const task = await this.prisma.task.create({
      data: {
        ...fields,
        userId,
        completedAt: completed ? new Date() : null,
        tags: tagIds ? { create: tagIds.map((tagId) => ({ tagId })) } : undefined,
        reminders:
          anchor && reminders?.length ? { create: reminderRows(anchor, reminders) } : undefined,
      },
      include: taskInclude,
    });
    this.events.emit(userId, 'tasks.changed');
    return toTaskDto(task);
  }

  async update(userId: string, id: string, input: UpdateTaskInput): Promise<TaskDto> {
    const existing = await this.findOwned(userId, id);
    const { completed, tagIds, categoryId, reminders, ...fields } = input;
    await this.assertLabelsOwned(userId, categoryId, tagIds);

    const merged = {
      startAt: fields.startAt !== undefined ? fields.startAt : existing.startAt,
      endAt: fields.endAt !== undefined ? fields.endAt : existing.endAt,
      dueAt: fields.dueAt !== undefined ? fields.dueAt : existing.dueAt,
    };
    const error = timeRangeError(merged.startAt, merged.endAt);
    if (error) throw new BadRequestException(error);

    const data: Prisma.TaskUpdateInput = { ...fields };
    if (completed !== undefined) {
      // 이미 완료된 일정을 다시 완료 처리해도 최초 완료 시각을 유지한다.
      data.completedAt = completed ? (existing.completedAt ?? new Date()) : null;
    }
    if (categoryId !== undefined) {
      data.category = categoryId ? { connect: { id: categoryId } } : { disconnect: true };
    }
    if (tagIds !== undefined) {
      data.tags = { deleteMany: {}, create: tagIds.map((tagId) => ({ tagId })) };
    }

    // 알림을 바꾸거나 기준 시각이 바뀌면 알림 시각을 다시 계산한다.
    const anchor = reminderAnchor(merged);
    const anchorChanged = anchor?.getTime() !== reminderAnchor(existing)?.getTime();
    if (reminders !== undefined || anchorChanged) {
      const offsets = reminders ?? existing.reminders.map((r) => r.offsetMinutes ?? 0);
      if (reminders?.length && !anchor) {
        throw new BadRequestException('reminders require startAt or dueAt');
      }
      // 시간을 지워서 기준이 없어지면 기존 알림은 함께 지운다.
      data.reminders = {
        deleteMany: {},
        create: anchor ? reminderRows(anchor, offsets) : [],
      };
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
