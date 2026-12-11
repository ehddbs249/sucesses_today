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
  createJournalEntrySchema,
  dateKeySchema,
  journalListQuerySchema,
  reorderJournalEntriesSchema,
  updateJournalEntrySchema,
  updateJournalSchema,
  type CreateJournalEntryInput,
  type JournalListQuery,
  type ReorderJournalEntriesInput,
  type UpdateJournalEntryInput,
  type UpdateJournalInput,
} from '@todo/shared';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { JournalsService } from './journals.service';

const datePipe = new ZodValidationPipe(dateKeySchema);

@Controller('journals')
export class JournalsController {
  constructor(private readonly journals: JournalsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(journalListQuerySchema)) query: JournalListQuery,
  ) {
    return this.journals.list(user.id, query);
  }

  @Get(':date')
  get(@CurrentUser() user: AuthUser, @Param('date', datePipe) date: string) {
    return this.journals.get(user.id, date);
  }

  @Put(':date')
  update(
    @CurrentUser() user: AuthUser,
    @Param('date', datePipe) date: string,
    @Body(new ZodValidationPipe(updateJournalSchema)) body: UpdateJournalInput,
  ) {
    return this.journals.update(user.id, date, body);
  }

  @Post(':date/entries')
  addEntry(
    @CurrentUser() user: AuthUser,
    @Param('date', datePipe) date: string,
    @Body(new ZodValidationPipe(createJournalEntrySchema)) body: CreateJournalEntryInput,
  ) {
    return this.journals.addEntry(user.id, date, body);
  }

  @Put(':date/entries/order')
  reorder(
    @CurrentUser() user: AuthUser,
    @Param('date', datePipe) date: string,
    @Body(new ZodValidationPipe(reorderJournalEntriesSchema)) body: ReorderJournalEntriesInput,
  ) {
    return this.journals.reorder(user.id, date, body.ids);
  }
}

@Controller('journal-entries')
export class JournalEntriesController {
  constructor(private readonly journals: JournalsService) {}

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateJournalEntrySchema)) body: UpdateJournalEntryInput,
  ) {
    return this.journals.updateEntry(user.id, id, body);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.journals.removeEntry(user.id, id);
  }
}
