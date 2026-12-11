import type { Prisma } from '@prisma/client';
import type { TaskDto } from '@todo/shared';

export const taskInclude = {
  tags: { select: { tagId: true } },
  reminders: { select: { offsetMinutes: true }, orderBy: { offsetMinutes: 'asc' } },
} satisfies Prisma.TaskInclude;
export type TaskWithRelations = Prisma.TaskGetPayload<{ include: typeof taskInclude }>;

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export function toTaskDto(task: TaskWithRelations): TaskDto {
  return {
    id: task.id,
    kind: task.kind,
    title: task.title,
    memo: task.memo,
    startAt: iso(task.startAt),
    endAt: iso(task.endAt),
    allDay: task.allDay,
    dueAt: iso(task.dueAt),
    priority: task.priority,
    urgent: task.urgent,
    completed: task.completedAt !== null,
    completedAt: iso(task.completedAt),
    categoryId: task.categoryId,
    goalId: task.goalId,
    milestoneId: task.milestoneId,
    tagIds: task.tags.map((t) => t.tagId).sort(),
    reminders: task.reminders.map((r) => r.offsetMinutes ?? 0),
    createdAt: task.createdAt.toISOString(),
    updatedAt: task.updatedAt.toISOString(),
  };
}
