import { Module } from '@nestjs/common';
import { JournalEntriesController, JournalsController } from './journals.controller';
import { JournalsService } from './journals.service';

@Module({
  controllers: [JournalsController, JournalEntriesController],
  providers: [JournalsService],
})
export class JournalsModule {}
