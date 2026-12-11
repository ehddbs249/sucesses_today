import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { GoalLog, Habit, HabitLog, Milestone, Prisma } from '@prisma/client';
import {
  habitScheduleError,
  metricError,
  type CreateGoalInput,
  type CreateHabitInput,
  type CreateMilestoneInput,
  type GoalDto,
  type GoalLogDto,
  type GoalLogInput,
  type GoalStatus,
  type HabitDto,
  type HabitQuery,
  type MilestoneDto,
  type UpdateGoalInput,
  type UpdateHabitInput,
  type UpdateMilestoneInput,
} from '@todo/shared';
import { EventsGateway } from '../events/events.gateway';
import { PrismaService } from '../prisma/prisma.service';

const iso = (d: Date | null) => (d ? d.toISOString() : null);

// 목록에서 현재 값을 보여주기 위해 가장 최근 기록 하나만 함께 읽는다.
const latestLog = {
  logs: { orderBy: { loggedAt: 'desc' }, take: 1 },
  categories: { orderBy: { position: 'asc' }, select: { categoryId: true } },
} satisfies Prisma.GoalInclude;
type GoalWithRelations = Prisma.GoalGetPayload<{ include: typeof latestLog }>;

const categoryRows = (ids: string[]) => ids.map((categoryId, position) => ({ categoryId, position }));

function toGoalDto(goal: GoalWithRelations): GoalDto {
  return {
    id: goal.id,
    categoryIds: goal.categories.map((c) => c.categoryId),
    title: goal.title,
    description: goal.description,
    targetDate: iso(goal.targetDate),
    unit: goal.unit,
    startValue: goal.startValue,
    targetValue: goal.targetValue,
    currentValue: goal.logs[0]?.value ?? null,
    status: goal.status,
    achievedAt: iso(goal.achievedAt),
    createdAt: goal.createdAt.toISOString(),
    updatedAt: goal.updatedAt.toISOString(),
  };
}

function toLogDto(log: GoalLog): GoalLogDto {
  return { id: log.id, value: log.value, loggedAt: log.loggedAt.toISOString() };
}

function toHabitDto(habit: Habit & { logs: HabitLog[] }): HabitDto {
  return {
    id: habit.id,
    goalId: habit.goalId,
    milestoneId: habit.milestoneId,
    title: habit.title,
    frequency: habit.frequency,
    weekdays: habit.weekdays,
    timesPerWeek: habit.timesPerWeek,
    createdAt: habit.createdAt.toISOString(),
    logs: habit.logs.map((l) => l.date).sort(),
  };
}

function toMilestoneDto(m: Milestone): MilestoneDto {
  return {
    id: m.id,
    goalId: m.goalId,
    title: m.title,
    dueDate: iso(m.dueDate),
    completed: m.completedAt !== null,
    completedAt: iso(m.completedAt),
    createdAt: m.createdAt.toISOString(),
  };
}

@Injectable()
export class GoalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsGateway,
  ) {}

  // ---------- 목표 ----------

  async list(userId: string, status?: GoalStatus): Promise<GoalDto[]> {
    const goals = await this.prisma.goal.findMany({
      where: { userId, deletedAt: null, status },
      include: latestLog,
      orderBy: [{ targetDate: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
    });
    return goals.map(toGoalDto);
  }

  async get(userId: string, id: string): Promise<GoalDto> {
    return toGoalDto(await this.findGoal(userId, id));
  }

  async create(userId: string, input: CreateGoalInput): Promise<GoalDto> {
    const { categoryIds, ...fields } = input;
    await this.assertCategoriesOwned(userId, categoryIds);
    const goal = await this.prisma.goal.create({
      data: {
        ...fields,
        userId,
        categories: categoryIds?.length ? { create: categoryRows(categoryIds) } : undefined,
      },
      include: latestLog,
    });
    this.events.emit(userId, 'goals.changed');
    return toGoalDto(goal);
  }

  async update(userId: string, id: string, input: UpdateGoalInput): Promise<GoalDto> {
    const existing = await this.findGoal(userId, id);
    await this.assertCategoriesOwned(userId, input.categoryIds);

    const startValue = input.startValue !== undefined ? input.startValue : existing.startValue;
    const targetValue = input.targetValue !== undefined ? input.targetValue : existing.targetValue;
    const error = metricError(startValue, targetValue);
    if (error) throw new BadRequestException(error);

    const { status, categoryIds, ...fields } = input;
    const data: Prisma.GoalUpdateInput = { ...fields };
    if (categoryIds !== undefined) {
      data.categories = { deleteMany: {}, create: categoryRows(categoryIds) };
    }
    if (status !== undefined && status !== existing.status) {
      data.status = status;
      data.achievedAt = status === 'ACHIEVED' ? new Date() : null;
    }

    const goal = await this.prisma.goal.update({ where: { id }, data, include: latestLog });
    this.events.emit(userId, 'goals.changed');
    return toGoalDto(goal);
  }

  /** 목표를 지우면 그 아래 세부목표·습관·할 일도 함께 지운다. (모두 소프트 삭제) */
  async remove(userId: string, id: string): Promise<void> {
    await this.findGoal(userId, id);
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.habit.updateMany({ where: { goalId: id, deletedAt: null }, data: { deletedAt: now } }),
      this.prisma.task.updateMany({ where: { goalId: id, deletedAt: null }, data: { deletedAt: now } }),
      this.prisma.milestone.updateMany({ where: { goalId: id, deletedAt: null }, data: { deletedAt: now } }),
      this.prisma.note.updateMany({ where: { goalId: id, deletedAt: null }, data: { deletedAt: now } }),
      this.prisma.goal.update({ where: { id }, data: { deletedAt: now } }),
    ]);
    this.events.emit(userId, 'goals.changed');
    this.events.emit(userId, 'habits.changed');
    this.events.emit(userId, 'tasks.changed');
  }

  // ---------- 세부목표 ----------

  /** goalId가 없으면 진행 중인 모든 목표의 세부목표 (할 일 보드에서 목표·세부목표를 고를 때) */
  async milestones(userId: string, goalId?: string): Promise<MilestoneDto[]> {
    if (goalId) await this.findGoal(userId, goalId);
    const rows = await this.prisma.milestone.findMany({
      where: goalId
        ? { goalId, deletedAt: null }
        : { userId, deletedAt: null, goal: { deletedAt: null, status: 'ACTIVE' } },
      orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
    });
    return rows.map(toMilestoneDto);
  }

  async createMilestone(userId: string, input: CreateMilestoneInput): Promise<MilestoneDto> {
    await this.findGoal(userId, input.goalId);
    const m = await this.prisma.milestone.create({ data: { ...input, userId } });
    this.events.emit(userId, 'goals.changed');
    return toMilestoneDto(m);
  }

  async updateMilestone(userId: string, id: string, input: UpdateMilestoneInput): Promise<MilestoneDto> {
    const existing = await this.findMilestone(userId, id);
    const { completed, ...fields } = input;
    const data: Prisma.MilestoneUpdateInput = { ...fields };
    if (completed !== undefined) {
      data.completedAt = completed ? (existing.completedAt ?? new Date()) : null;
    }
    const m = await this.prisma.milestone.update({ where: { id }, data });
    this.events.emit(userId, 'goals.changed');
    return toMilestoneDto(m);
  }

  /** 세부목표를 지우면 그 안의 할 일·습관도 함께 지운다. 기록은 목표 기록으로 남긴다. */
  async removeMilestone(userId: string, id: string): Promise<void> {
    await this.findMilestone(userId, id);
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.habit.updateMany({ where: { milestoneId: id, deletedAt: null }, data: { deletedAt: now } }),
      this.prisma.task.updateMany({ where: { milestoneId: id, deletedAt: null }, data: { deletedAt: now } }),
      this.prisma.note.updateMany({ where: { milestoneId: id }, data: { milestoneId: null } }),
      this.prisma.milestone.update({ where: { id }, data: { deletedAt: now } }),
    ]);
    this.events.emit(userId, 'goals.changed');
    this.events.emit(userId, 'habits.changed');
    this.events.emit(userId, 'tasks.changed');
  }

  // ---------- 수치 기록 ----------

  async logs(userId: string, goalId: string): Promise<GoalLogDto[]> {
    await this.findGoal(userId, goalId);
    const logs = await this.prisma.goalLog.findMany({
      where: { goalId },
      orderBy: { loggedAt: 'asc' },
    });
    return logs.map(toLogDto);
  }

  async addLog(userId: string, goalId: string, input: GoalLogInput): Promise<GoalLogDto> {
    const goal = await this.findGoal(userId, goalId);
    if (goal.startValue === null) throw new BadRequestException('Goal has no metric');
    const log = await this.prisma.goalLog.create({ data: { goalId, ...input } });
    this.events.emit(userId, 'goals.changed');
    return toLogDto(log);
  }

  async removeLog(userId: string, goalId: string, logId: string): Promise<void> {
    await this.findGoal(userId, goalId);
    const { count } = await this.prisma.goalLog.deleteMany({ where: { id: logId, goalId } });
    if (count === 0) throw new NotFoundException('Log not found');
    this.events.emit(userId, 'goals.changed');
  }

  // ---------- 습관 ----------

  async habits(userId: string, query: HabitQuery): Promise<HabitDto[]> {
    const habits = await this.prisma.habit.findMany({
      where: {
        userId,
        deletedAt: null,
        goalId: query.goalId,
        goal: { deletedAt: null },
      },
      include: { logs: { where: { date: { gte: query.from, lte: query.to } } } },
      orderBy: { createdAt: 'asc' },
    });
    return habits.map(toHabitDto);
  }

  async createHabit(userId: string, input: CreateHabitInput): Promise<HabitDto> {
    await this.findGoal(userId, input.goalId);
    await this.assertMilestoneInGoal(userId, input.milestoneId, input.goalId);
    const habit = await this.prisma.habit.create({
      data: { ...input, timesPerWeek: input.timesPerWeek ?? null, userId },
      include: { logs: true },
    });
    this.events.emit(userId, 'habits.changed');
    return toHabitDto(habit);
  }

  async updateHabit(userId: string, id: string, input: UpdateHabitInput): Promise<HabitDto> {
    const existing = await this.findHabit(userId, id);
    const error = habitScheduleError(
      input.frequency ?? existing.frequency,
      input.weekdays ?? existing.weekdays,
      input.timesPerWeek !== undefined ? input.timesPerWeek : existing.timesPerWeek,
    );
    if (error) throw new BadRequestException(error);
    await this.assertMilestoneInGoal(userId, input.milestoneId, existing.goalId);

    const habit = await this.prisma.habit.update({
      where: { id },
      data: input,
      include: { logs: { take: 0 } },
    });
    this.events.emit(userId, 'habits.changed');
    return toHabitDto(habit);
  }

  async removeHabit(userId: string, id: string): Promise<void> {
    await this.findHabit(userId, id);
    await this.prisma.habit.update({ where: { id }, data: { deletedAt: new Date() } });
    this.events.emit(userId, 'habits.changed');
  }

  /** 그날 습관을 했다고 표시한다. 같은 날 두 번 체크해도 하나만 남는다. */
  async check(userId: string, habitId: string, date: string): Promise<void> {
    await this.findHabit(userId, habitId);
    await this.prisma.habitLog.upsert({
      where: { habitId_date: { habitId, date } },
      create: { habitId, date },
      update: {},
    });
    this.events.emit(userId, 'habits.changed');
  }

  async uncheck(userId: string, habitId: string, date: string): Promise<void> {
    await this.findHabit(userId, habitId);
    await this.prisma.habitLog.deleteMany({ where: { habitId, date } });
    this.events.emit(userId, 'habits.changed');
  }

  // ---------- helpers ----------

  private async findGoal(userId: string, id: string) {
    const goal = await this.prisma.goal.findFirst({
      where: { id, userId, deletedAt: null },
      include: latestLog,
    });
    if (!goal) throw new NotFoundException('Goal not found');
    return goal;
  }

  private async findHabit(userId: string, id: string) {
    const habit = await this.prisma.habit.findFirst({
      where: { id, userId, deletedAt: null, goal: { deletedAt: null } },
    });
    if (!habit) throw new NotFoundException('Habit not found');
    return habit;
  }

  private async findMilestone(userId: string, id: string) {
    const m = await this.prisma.milestone.findFirst({
      where: { id, userId, deletedAt: null, goal: { deletedAt: null } },
    });
    if (!m) throw new NotFoundException('Milestone not found');
    return m;
  }

  /** 습관을 다른 목표의 세부목표에 넣지 못하게 한다. */
  private async assertMilestoneInGoal(userId: string, milestoneId: string | null | undefined, goalId: string) {
    if (!milestoneId) return;
    const m = await this.prisma.milestone.findFirst({
      where: { id: milestoneId, userId, goalId, deletedAt: null },
      select: { id: true },
    });
    if (!m) throw new BadRequestException('Unknown milestoneId for this goal');
  }

  private async assertCategoriesOwned(userId: string, categoryIds: string[] | undefined) {
    if (!categoryIds?.length) return;
    const count = await this.prisma.category.count({
      where: { id: { in: categoryIds }, userId, deletedAt: null },
    });
    if (count !== categoryIds.length) throw new BadRequestException('Unknown categoryIds');
  }
}
