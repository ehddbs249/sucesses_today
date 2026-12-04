import { Controller, Get, Query } from '@nestjs/common';
import { reminderQuerySchema, type ReminderQuery, type UpcomingReminderDto } from '@todo/shared';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { PrismaService } from '../prisma/prisma.service';

@Controller('reminders')
export class RemindersController {
  constructor(private readonly prisma: PrismaService) {}

  /** [from, to] 사이에 울릴 알림. 완료했거나 삭제한 할일의 알림은 뺀다. */
  @Get()
  async upcoming(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(reminderQuerySchema)) query: ReminderQuery,
  ): Promise<UpcomingReminderDto[]> {
    const reminders = await this.prisma.reminder.findMany({
      where: {
        remindAt: { gte: query.from, lte: query.to },
        task: { userId: user.id, deletedAt: null, completedAt: null },
      },
      include: { task: { select: { title: true } } },
      orderBy: { remindAt: 'asc' },
    });
    return reminders.map((r) => ({
      id: r.id,
      taskId: r.taskId,
      title: r.task.title,
      remindAt: r.remindAt.toISOString(),
      offsetMinutes: r.offsetMinutes ?? 0,
    }));
  }
}
