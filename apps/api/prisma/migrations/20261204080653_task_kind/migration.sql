-- CreateEnum
CREATE TYPE "TaskKind" AS ENUM ('EVENT', 'TODO');

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "kind" "TaskKind" NOT NULL DEFAULT 'TODO';

-- 기존 데이터 변환: 시작 시각이 있으면 일정, 없으면 할일
UPDATE "Task" SET "kind" = 'EVENT' WHERE "startAt" IS NOT NULL;

-- 일정에는 마감·우선순위·완료가 없다
UPDATE "Task"
SET "dueAt" = NULL, "completedAt" = NULL, "priority" = 'MEDIUM'
WHERE "kind" = 'EVENT';

-- 할일에는 시간·알림이 없다
DELETE FROM "Reminder" r USING "Task" t WHERE r."taskId" = t."id" AND t."kind" = 'TODO';
UPDATE "Task" SET "endAt" = NULL, "allDay" = false WHERE "kind" = 'TODO';
