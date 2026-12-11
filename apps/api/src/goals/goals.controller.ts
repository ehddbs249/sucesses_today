import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  createGoalSchema,
  createHabitSchema,
  createMilestoneSchema,
  dateKeySchema,
  goalLogSchema,
  goalStatuses,
  habitQuerySchema,
  updateGoalSchema,
  updateHabitSchema,
  updateMilestoneSchema,
  type CreateGoalInput,
  type CreateHabitInput,
  type CreateMilestoneInput,
  type GoalLogInput,
  type GoalStatus,
  type HabitQuery,
  type UpdateGoalInput,
  type UpdateHabitInput,
  type UpdateMilestoneInput,
} from '@todo/shared';
import { z } from 'zod';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { GoalsService } from './goals.service';

const goalListQuery = z.object({ status: z.enum(goalStatuses).optional() });
const milestoneListQuery = z.object({ goalId: z.string().uuid().optional() });

@Controller('goals')
export class GoalsController {
  constructor(private readonly goals: GoalsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(goalListQuery)) query: { status?: GoalStatus },
  ) {
    return this.goals.list(user.id, query.status);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.goals.get(user.id, id);
  }

  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createGoalSchema)) body: CreateGoalInput,
  ) {
    return this.goals.create(user.id, body);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateGoalSchema)) body: UpdateGoalInput,
  ) {
    return this.goals.update(user.id, id, body);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.goals.remove(user.id, id);
  }

  @Get(':id/logs')
  logs(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.goals.logs(user.id, id);
  }

  @Post(':id/logs')
  addLog(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(goalLogSchema)) body: GoalLogInput,
  ) {
    return this.goals.addLog(user.id, id, body);
  }

  @Delete(':id/logs/:logId')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeLog(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('logId', ParseUUIDPipe) logId: string,
  ) {
    return this.goals.removeLog(user.id, id, logId);
  }
}

@Controller('habits')
export class HabitsController {
  constructor(private readonly goals: GoalsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(habitQuerySchema)) query: HabitQuery,
  ) {
    return this.goals.habits(user.id, query);
  }

  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createHabitSchema)) body: CreateHabitInput,
  ) {
    return this.goals.createHabit(user.id, body);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateHabitSchema)) body: UpdateHabitInput,
  ) {
    return this.goals.updateHabit(user.id, id, body);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.goals.removeHabit(user.id, id);
  }

  /** 그날 했음 (PUT: 여러 번 보내도 결과가 같다) */
  @Put(':id/logs/:date')
  @HttpCode(HttpStatus.NO_CONTENT)
  check(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('date', new ZodValidationPipe(dateKeySchema)) date: string,
  ) {
    return this.goals.check(user.id, id, date);
  }

  @Delete(':id/logs/:date')
  @HttpCode(HttpStatus.NO_CONTENT)
  uncheck(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('date', new ZodValidationPipe(dateKeySchema)) date: string,
  ) {
    return this.goals.uncheck(user.id, id, date);
  }
}

@Controller('milestones')
export class MilestonesController {
  constructor(private readonly goals: GoalsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(milestoneListQuery)) query: { goalId?: string },
  ) {
    return this.goals.milestones(user.id, query.goalId);
  }

  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createMilestoneSchema)) body: CreateMilestoneInput,
  ) {
    return this.goals.createMilestone(user.id, body);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateMilestoneSchema)) body: UpdateMilestoneInput,
  ) {
    return this.goals.updateMilestone(user.id, id, body);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.goals.removeMilestone(user.id, id);
  }
}
