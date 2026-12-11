import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type {
  CreateJournalEntryInput,
  JournalDto,
  JournalEntryDto,
  JournalListQuery,
  JournalSummaryDto,
  UpdateJournalEntryInput,
  UpdateJournalInput,
} from '@todo/shared';
import { EventsGateway } from '../events/events.gateway';
import { PrismaService } from '../prisma/prisma.service';

const titled = { select: { title: true, deletedAt: true } } as const;

// 카드에 원본(할 일·습관)의 현재 상태와 어느 목표·세부목표인지를 함께 보여준다.
const entryInclude = {
  task: {
    select: {
      title: true,
      kind: true,
      completedAt: true,
      deletedAt: true,
      categoryId: true,
      goalId: true,
      goal: titled,
      milestone: titled,
    },
  },
  habit: {
    select: {
      title: true,
      deletedAt: true,
      goalId: true,
      goal: {
        select: {
          title: true,
          deletedAt: true,
          categories: { select: { categoryId: true }, orderBy: { position: 'asc' }, take: 1 },
        },
      },
      milestone: titled,
    },
  },
} satisfies Prisma.JournalEntryInclude;
type EntryWithSource = Prisma.JournalEntryGetPayload<{ include: typeof entryInclude }>;

const alive = <T extends { deletedAt: Date | null }>(v: T | null) => (v && !v.deletedAt ? v : null);

function toEntryDto(e: EntryWithSource): JournalEntryDto {
  const base = {
    id: e.id,
    taskId: e.taskId,
    habitId: e.habitId,
    rating: e.rating,
    note: e.note,
    remember: e.remember,
    position: e.position,
  };
  const task = alive(e.task);
  if (e.taskId) {
    const goal = alive(task?.goal ?? null);
    return {
      ...base,
      source: 'TASK',
      title: task?.title ?? e.title,
      sourceDeleted: !task,
      taskKind: task?.kind ?? null,
      completed: task ? task.completedAt !== null : null,
      goalId: goal ? task!.goalId : null,
      goalTitle: goal?.title ?? null,
      milestoneTitle: alive(task?.milestone ?? null)?.title ?? null,
      categoryId: task?.categoryId ?? null,
    };
  }
  const habit = alive(e.habit);
  if (e.habitId) {
    const goal = alive(habit?.goal ?? null);
    return {
      ...base,
      source: 'HABIT',
      title: habit?.title ?? e.title,
      sourceDeleted: !habit || !goal,
      taskKind: null,
      completed: null,
      goalId: goal ? habit!.goalId : null,
      goalTitle: goal?.title ?? null,
      milestoneTitle: alive(habit?.milestone ?? null)?.title ?? null,
      categoryId: goal?.categories[0]?.categoryId ?? null,
    };
  }
  return {
    ...base,
    source: 'FREE',
    title: e.title,
    sourceDeleted: false,
    taskKind: null,
    completed: null,
    goalId: null,
    goalTitle: null,
    milestoneTitle: null,
    categoryId: null,
  };
}

@Injectable()
export class JournalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsGateway,
  ) {}

  /** 기간 안에 무언가 적은 날들의 요약 (달력·최근 회고 목록용) */
  async list(userId: string, { from, to }: JournalListQuery): Promise<JournalSummaryDto[]> {
    const journals = await this.prisma.journal.findMany({
      where: { userId, date: { gte: from, lte: to } },
      include: { entries: { where: { deletedAt: null }, select: { rating: true } } },
      orderBy: { date: 'desc' },
    });
    return journals
      .filter((j) => j.mood !== null || j.content.trim() || j.entries.length)
      .map((j) => {
        const ratings = j.entries.map((e) => e.rating).filter((r): r is number => r !== null);
        return {
          date: j.date,
          mood: j.mood,
          entryCount: j.entries.length,
          averageRating: ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null,
          hasContent: Boolean(j.content.trim()),
        };
      });
  }

  /** 아직 쓰지 않은 날도 빈 회고로 돌려준다. */
  async get(userId: string, date: string): Promise<JournalDto> {
    const journal = await this.prisma.journal.findUnique({
      where: { userId_date: { userId, date } },
      include: {
        entries: { where: { deletedAt: null }, include: entryInclude, orderBy: { position: 'asc' } },
      },
    });
    if (!journal) return { date, mood: null, content: '', entries: [], updatedAt: null };
    return {
      date,
      mood: journal.mood,
      content: journal.content,
      entries: journal.entries.map(toEntryDto),
      updatedAt: journal.updatedAt.toISOString(),
    };
  }

  async update(userId: string, date: string, input: UpdateJournalInput): Promise<JournalDto> {
    await this.prisma.journal.upsert({
      where: { userId_date: { userId, date } },
      create: { userId, date, ...input },
      update: input,
    });
    this.events.emit(userId, 'journals.changed');
    return this.get(userId, date);
  }

  async addEntry(userId: string, date: string, input: CreateJournalEntryInput): Promise<JournalEntryDto> {
    const title = await this.sourceTitle(userId, input);
    const journal = await this.prisma.journal.upsert({
      where: { userId_date: { userId, date } },
      create: { userId, date },
      update: {},
    });

    const existing = await this.prisma.journalEntry.findMany({
      where: { journalId: journal.id, deletedAt: null },
      orderBy: { position: 'asc' },
      select: { id: true, taskId: true, habitId: true },
    });
    const duplicate = existing.some(
      (e) => (input.taskId && e.taskId === input.taskId) || (input.habitId && e.habitId === input.habitId),
    );
    if (duplicate) throw new ConflictException('Already in this journal');

    const at = Math.min(input.position ?? existing.length, existing.length);
    const entry = await this.prisma.$transaction(async (tx) => {
      // 끼워 넣은 자리 뒤의 카드들을 한 칸씩 민다.
      for (const [i, e] of existing.entries()) {
        if (i >= at) await tx.journalEntry.update({ where: { id: e.id }, data: { position: i + 1 } });
      }
      return tx.journalEntry.create({
        data: {
          journalId: journal.id,
          taskId: input.taskId,
          habitId: input.habitId,
          title,
          position: at,
        },
        include: entryInclude,
      });
    });
    this.events.emit(userId, 'journals.changed');
    return toEntryDto(entry);
  }

  async reorder(userId: string, date: string, ids: string[]): Promise<JournalDto> {
    const journal = await this.prisma.journal.findUnique({ where: { userId_date: { userId, date } } });
    const current = journal
      ? await this.prisma.journalEntry.findMany({
          where: { journalId: journal.id, deletedAt: null },
          select: { id: true },
        })
      : [];
    const same = current.length === ids.length && current.every((e) => ids.includes(e.id));
    if (!same) throw new BadRequestException('ids must list every card of the journal exactly once');

    await this.prisma.$transaction(
      ids.map((id, position) => this.prisma.journalEntry.update({ where: { id }, data: { position } })),
    );
    this.events.emit(userId, 'journals.changed');
    return this.get(userId, date);
  }

  async updateEntry(userId: string, id: string, input: UpdateJournalEntryInput): Promise<JournalEntryDto> {
    const existing = await this.findEntry(userId, id);
    // 할 일·습관 카드의 제목은 원본을 따른다. 자유 카드만 제목을 바꿀 수 있다.
    if (input.title !== undefined && (existing.taskId || existing.habitId)) {
      throw new BadRequestException('title can only be changed on free cards');
    }
    const entry = await this.prisma.journalEntry.update({
      where: { id },
      data: input,
      include: entryInclude,
    });
    this.events.emit(userId, 'journals.changed');
    return toEntryDto(entry);
  }

  async removeEntry(userId: string, id: string): Promise<void> {
    await this.findEntry(userId, id);
    await this.prisma.journalEntry.update({ where: { id }, data: { deletedAt: new Date() } });
    this.events.emit(userId, 'journals.changed');
  }

  private async findEntry(userId: string, id: string) {
    const entry = await this.prisma.journalEntry.findFirst({
      where: { id, deletedAt: null, journal: { userId } },
    });
    if (!entry) throw new NotFoundException('Journal entry not found');
    return entry;
  }

  /** 붙이려는 할 일·습관이 내 것인지 확인하고, 카드에 남겨둘 제목을 정한다. */
  private async sourceTitle(userId: string, input: CreateJournalEntryInput): Promise<string> {
    if (input.taskId) {
      const task = await this.prisma.task.findFirst({
        where: { id: input.taskId, userId, deletedAt: null },
        select: { title: true },
      });
      if (!task) throw new BadRequestException('Unknown taskId');
      return task.title;
    }
    if (input.habitId) {
      const habit = await this.prisma.habit.findFirst({
        where: { id: input.habitId, userId, deletedAt: null, goal: { deletedAt: null } },
        select: { title: true },
      });
      if (!habit) throw new BadRequestException('Unknown habitId');
      return habit.title;
    }
    return input.title!;
  }
}
