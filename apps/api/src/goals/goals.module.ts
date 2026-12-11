import { Module } from '@nestjs/common';
import { GoalsController, HabitsController, MilestonesController } from './goals.controller';
import { GoalsService } from './goals.service';

@Module({
  controllers: [GoalsController, HabitsController, MilestonesController],
  providers: [GoalsService],
})
export class GoalsModule {}
