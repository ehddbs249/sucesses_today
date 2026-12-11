-- 카테고리 순서
ALTER TABLE "Category" ADD COLUMN "sortOrder" INTEGER NOT NULL DEFAULT 0;
UPDATE "Category" c SET "sortOrder" = sub.rn - 1
FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY "userId" ORDER BY "createdAt") AS rn FROM "Category") sub
WHERE c.id = sub.id;

-- 목표 ↔ 카테고리 (여러 개)
CREATE TABLE "GoalCategory" (
    "goalId" UUID NOT NULL,
    "categoryId" UUID NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "GoalCategory_pkey" PRIMARY KEY ("goalId","categoryId")
);
CREATE INDEX "GoalCategory_categoryId_idx" ON "GoalCategory"("categoryId");
ALTER TABLE "GoalCategory" ADD CONSTRAINT "GoalCategory_goalId_fkey" FOREIGN KEY ("goalId") REFERENCES "Goal"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GoalCategory" ADD CONSTRAINT "GoalCategory_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 기존 단일 카테고리를 옮긴 뒤 컬럼 제거
INSERT INTO "GoalCategory" ("goalId", "categoryId", "position")
SELECT "id", "categoryId", 0 FROM "Goal" WHERE "categoryId" IS NOT NULL;

ALTER TABLE "Goal" DROP CONSTRAINT "Goal_categoryId_fkey";
ALTER TABLE "Goal" DROP COLUMN "categoryId";

-- 기록
CREATE TABLE "Note" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "goalId" UUID NOT NULL,
    "milestoneId" UUID,
    "title" TEXT,
    "content" TEXT NOT NULL,
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Note_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Note_userId_createdAt_idx" ON "Note"("userId", "createdAt");
CREATE INDEX "Note_goalId_idx" ON "Note"("goalId");
ALTER TABLE "Note" ADD CONSTRAINT "Note_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Note" ADD CONSTRAINT "Note_goalId_fkey" FOREIGN KEY ("goalId") REFERENCES "Goal"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Note" ADD CONSTRAINT "Note_milestoneId_fkey" FOREIGN KEY ("milestoneId") REFERENCES "Milestone"("id") ON DELETE SET NULL ON UPDATE CASCADE;
