import { Module } from '@nestjs/common';
import { RemindersController } from './reminders.controller';
import { TasksController } from './tasks.controller';
import { TasksService } from './tasks.service';

@Module({
  controllers: [TasksController, RemindersController],
  providers: [TasksService],
})
export class TasksModule {}
