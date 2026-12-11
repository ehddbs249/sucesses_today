import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from './auth/auth.module';
import { validateEnv } from './config/env';
import { EventsModule } from './events/events.module';
import { GoalsModule } from './goals/goals.module';
import { HealthController } from './health.controller';
import { LabelsModule } from './labels/labels.module';
import { JournalsModule } from './journals/journals.module';
import { NotesModule } from './notes/notes.module';
import { PrismaModule } from './prisma/prisma.module';
import { TasksModule } from './tasks/tasks.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: process.env.NODE_ENV === 'test' ? '.env.test' : '.env',
      validate: validateEnv,
    }),
    PrismaModule,
    EventsModule,
    AuthModule,
    TasksModule,
    LabelsModule,
    GoalsModule,
    NotesModule,
    JournalsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
