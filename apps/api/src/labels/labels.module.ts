import { Module } from '@nestjs/common';
import { CategoriesService } from './categories.service';
import { CategoriesController, TagsController } from './labels.controller';
import { TagsService } from './tags.service';

@Module({
  controllers: [CategoriesController, TagsController],
  providers: [CategoriesService, TagsService],
})
export class LabelsModule {}
