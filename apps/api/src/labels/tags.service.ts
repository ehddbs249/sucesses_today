import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Tag } from '@prisma/client';
import type { CreateTagInput, TagDto, UpdateTagInput } from '@todo/shared';
import { EventsGateway } from '../events/events.gateway';
import { PrismaService } from '../prisma/prisma.service';

export function toTagDto(t: Tag): TagDto {
  return {
    id: t.id,
    name: t.name,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

@Injectable()
export class TagsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsGateway,
  ) {}

  async list(userId: string): Promise<TagDto[]> {
    const tags = await this.prisma.tag.findMany({
      where: { userId, deletedAt: null },
      orderBy: { name: 'asc' },
    });
    return tags.map(toTagDto);
  }

  async create(userId: string, input: CreateTagInput): Promise<TagDto> {
    await this.assertNameFree(userId, input.name);
    const created = await this.prisma.tag.create({ data: { ...input, userId } });
    this.events.emit(userId, 'tags.changed');
    return toTagDto(created);
  }

  async update(userId: string, id: string, input: UpdateTagInput): Promise<TagDto> {
    await this.findOwned(userId, id);
    if (input.name !== undefined) await this.assertNameFree(userId, input.name, id);
    const updated = await this.prisma.tag.update({ where: { id }, data: input });
    this.events.emit(userId, 'tags.changed');
    return toTagDto(updated);
  }

  /** 소프트 삭제하고 할일과의 연결은 끊는다. */
  async remove(userId: string, id: string): Promise<void> {
    await this.findOwned(userId, id);
    await this.prisma.$transaction([
      this.prisma.taskTag.deleteMany({ where: { tagId: id } }),
      this.prisma.tag.update({ where: { id }, data: { deletedAt: new Date() } }),
    ]);
    this.events.emit(userId, 'tags.changed');
    this.events.emit(userId, 'tasks.changed');
  }

  private async findOwned(userId: string, id: string) {
    const tag = await this.prisma.tag.findFirst({ where: { id, userId, deletedAt: null } });
    if (!tag) throw new NotFoundException('Tag not found');
    return tag;
  }

  private async assertNameFree(userId: string, name: string, exceptId?: string) {
    const dup = await this.prisma.tag.findFirst({
      where: {
        userId,
        deletedAt: null,
        name: { equals: name, mode: 'insensitive' },
        id: exceptId ? { not: exceptId } : undefined,
      },
    });
    if (dup) throw new ConflictException('Tag name already exists');
  }
}
