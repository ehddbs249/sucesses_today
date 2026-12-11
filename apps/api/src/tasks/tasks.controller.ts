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
  Query,
} from '@nestjs/common';
import {
  archiveQuerySchema,
  bulkCreateTodosSchema,
  dayTasksQuerySchema,
  type DayTasksQuery,
  createTaskSchema,
  type ArchiveQuery,
  type BulkCreateTodosInput,
  taskQuerySchema,
  updateTaskSchema,
  type CreateTaskInput,
  type TaskQuery,
  type UpdateTaskInput,
} from '@todo/shared';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { TasksService } from './tasks.service';

@Controller('tasks')
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(taskQuerySchema)) query: TaskQuery,
  ) {
    return this.tasks.list(user.id, query);
  }

  // ':id'보다 먼저 선언해야 'archive'가 id로 해석되지 않는다.
  @Get('archive')
  archive(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(archiveQuerySchema)) query: ArchiveQuery,
  ) {
    return this.tasks.archive(user.id, query);
  }

  @Get('day')
  day(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(dayTasksQuerySchema)) query: DayTasksQuery,
  ) {
    return this.tasks.day(user.id, query);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.tasks.get(user.id, id);
  }

  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createTaskSchema)) body: CreateTaskInput,
  ) {
    return this.tasks.create(user.id, body);
  }

  @Post('bulk')
  bulkCreate(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(bulkCreateTodosSchema)) body: BulkCreateTodosInput,
  ) {
    return this.tasks.bulkCreateTodos(user.id, body.items);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateTaskSchema)) body: UpdateTaskInput,
  ) {
    return this.tasks.update(user.id, id, body);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.tasks.remove(user.id, id);
  }
}
