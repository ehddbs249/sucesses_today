import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Category } from '@prisma/client';
import type { CategoryDto, CreateCategoryInput, UpdateCategoryInput } from '@todo/shared';
import { EventsGateway } from '../events/events.gateway';
import { PrismaService } from '../prisma/prisma.service';

export function toCategoryDto(c: Category): CategoryDto {
  return {
    id: c.id,
    name: c.name,
    color: c.color,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

@Injectable()
export class CategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsGateway,
  ) {}

  async list(userId: string): Promise<CategoryDto[]> {
    const categories = await this.prisma.category.findMany({
      where: { userId, deletedAt: null },
      orderBy: { createdAt: 'asc' },
    });
    return categories.map(toCategoryDto);
  }

  async create(userId: string, input: CreateCategoryInput): Promise<CategoryDto> {
    await this.assertNameFree(userId, input.name);
    const created = await this.prisma.category.create({ data: { ...input, userId } });
    this.events.emit(userId, 'categories.changed');
    return toCategoryDto(created);
  }

  async update(userId: string, id: string, input: UpdateCategoryInput): Promise<CategoryDto> {
    await this.findOwned(userId, id);
    if (input.name !== undefined) await this.assertNameFree(userId, input.name, id);
    const updated = await this.prisma.category.update({ where: { id }, data: input });
    this.events.emit(userId, 'categories.changed');
    return toCategoryDto(updated);
  }

  /** 소프트 삭제하고, 이 카테고리를 쓰던 할일은 "카테고리 없음"으로 돌린다. */
  async remove(userId: string, id: string): Promise<void> {
    await this.findOwned(userId, id);
    await this.prisma.$transaction([
      this.prisma.task.updateMany({ where: { userId, categoryId: id }, data: { categoryId: null } }),
      this.prisma.category.update({ where: { id }, data: { deletedAt: new Date() } }),
    ]);
    this.events.emit(userId, 'categories.changed');
    this.events.emit(userId, 'tasks.changed');
  }

  private async findOwned(userId: string, id: string) {
    const category = await this.prisma.category.findFirst({
      where: { id, userId, deletedAt: null },
    });
    if (!category) throw new NotFoundException('Category not found');
    return category;
  }

  private async assertNameFree(userId: string, name: string, exceptId?: string) {
    const dup = await this.prisma.category.findFirst({
      where: {
        userId,
        deletedAt: null,
        name: { equals: name, mode: 'insensitive' },
        id: exceptId ? { not: exceptId } : undefined,
      },
    });
    if (dup) throw new ConflictException('Category name already exists');
  }
}
