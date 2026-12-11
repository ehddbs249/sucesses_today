import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { CreateNoteInput, NoteDto, NoteQuery, Page, UpdateNoteInput } from '@todo/shared';
import { EventsGateway } from '../events/events.gateway';
import { PrismaService } from '../prisma/prisma.service';

// 어느 목표·세부목표의 기록인지 화면에 바로 보여주기 위해 이름을 함께 읽는다.
const noteInclude = {
  goal: { select: { title: true } },
  milestone: { select: { title: true, deletedAt: true } },
} satisfies Prisma.NoteInclude;
type NoteWithNames = Prisma.NoteGetPayload<{ include: typeof noteInclude }>;

function toNoteDto(n: NoteWithNames): NoteDto {
  return {
    id: n.id,
    goalId: n.goalId,
    goalTitle: n.goal.title,
    milestoneId: n.milestoneId,
    milestoneTitle: n.milestone && !n.milestone.deletedAt ? n.milestone.title : null,
    title: n.title,
    content: n.content,
    pinned: n.pinned,
    createdAt: n.createdAt.toISOString(),
    updatedAt: n.updatedAt.toISOString(),
  };
}

@Injectable()
export class NotesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsGateway,
  ) {}

  /** 고정한 기록 먼저, 그다음 최신 순. 목표·세부목표·카테고리·검색어로 거른다. */
  async list(userId: string, query: NoteQuery): Promise<Page<NoteDto>> {
    const where: Prisma.NoteWhereInput = {
      userId,
      deletedAt: null,
      goal: {
        deletedAt: null,
        ...(query.categoryId ? { categories: { some: { categoryId: query.categoryId } } } : {}),
      },
      goalId: query.goalId,
      milestoneId: query.milestoneId,
    };
    if (query.q) {
      where.OR = [
        { title: { contains: query.q, mode: 'insensitive' } },
        { content: { contains: query.q, mode: 'insensitive' } },
      ];
    }

    const rows = await this.prisma.note.findMany({
      where,
      include: noteInclude,
      orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > query.limit;
    const items = rows.slice(0, query.limit).map(toNoteDto);
    return { items, nextCursor: hasMore ? items[items.length - 1]!.id : null };
  }

  async create(userId: string, input: CreateNoteInput): Promise<NoteDto> {
    await this.assertGoal(userId, input.goalId);
    await this.assertMilestone(userId, input.milestoneId, input.goalId);
    const note = await this.prisma.note.create({ data: { ...input, userId }, include: noteInclude });
    this.events.emit(userId, 'notes.changed');
    return toNoteDto(note);
  }

  async update(userId: string, id: string, input: UpdateNoteInput): Promise<NoteDto> {
    const existing = await this.findOwned(userId, id);
    await this.assertMilestone(userId, input.milestoneId, existing.goalId);
    const note = await this.prisma.note.update({ where: { id }, data: input, include: noteInclude });
    this.events.emit(userId, 'notes.changed');
    return toNoteDto(note);
  }

  async remove(userId: string, id: string): Promise<void> {
    await this.findOwned(userId, id);
    await this.prisma.note.update({ where: { id }, data: { deletedAt: new Date() } });
    this.events.emit(userId, 'notes.changed');
  }

  private async findOwned(userId: string, id: string) {
    const note = await this.prisma.note.findFirst({
      where: { id, userId, deletedAt: null, goal: { deletedAt: null } },
    });
    if (!note) throw new NotFoundException('Note not found');
    return note;
  }

  private async assertGoal(userId: string, goalId: string) {
    const goal = await this.prisma.goal.findFirst({
      where: { id: goalId, userId, deletedAt: null },
      select: { id: true },
    });
    if (!goal) throw new NotFoundException('Goal not found');
  }

  private async assertMilestone(userId: string, milestoneId: string | null | undefined, goalId: string) {
    if (!milestoneId) return;
    const m = await this.prisma.milestone.findFirst({
      where: { id: milestoneId, userId, goalId, deletedAt: null },
      select: { id: true },
    });
    if (!m) throw new BadRequestException('Unknown milestoneId for this goal');
  }
}
