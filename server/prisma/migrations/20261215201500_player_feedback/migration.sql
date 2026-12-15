-- CreateEnum
CREATE TYPE "FeedbackKind" AS ENUM ('feedback', 'idea', 'bug');

-- CreateTable
CREATE TABLE "FeedbackThread" (
    "id" SERIAL NOT NULL,
    "ownerId" INTEGER NOT NULL,
    "kind" "FeedbackKind" NOT NULL,
    "preview" VARCHAR(100) NOT NULL,
    "lastPostedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "waiting" BOOLEAN NOT NULL DEFAULT true,
    "unread" BOOLEAN NOT NULL DEFAULT false,
    "revision" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "FeedbackThread_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeedbackMessage" (
    "threadId" INTEGER NOT NULL,
    "seq" INTEGER NOT NULL,
    "authorId" INTEGER,
    "fromAdmin" BOOLEAN NOT NULL,
    "text" VARCHAR(2000) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeedbackMessage_pkey" PRIMARY KEY ("threadId","seq")
);

-- CreateIndex
CREATE INDEX "FeedbackThread_ownerId_lastPostedAt_id_idx" ON "FeedbackThread"("ownerId", "lastPostedAt", "id");

-- CreateIndex
CREATE INDEX "FeedbackThread_ownerId_unread_idx" ON "FeedbackThread"("ownerId", "unread");

-- CreateIndex
CREATE INDEX "FeedbackThread_waiting_lastPostedAt_id_idx" ON "FeedbackThread"("waiting", "lastPostedAt", "id");

-- CreateIndex
CREATE INDEX "FeedbackThread_lastPostedAt_id_idx" ON "FeedbackThread"("lastPostedAt", "id");

-- CreateIndex
CREATE INDEX "FeedbackMessage_authorId_idx" ON "FeedbackMessage"("authorId");

-- AddForeignKey
ALTER TABLE "FeedbackThread" ADD CONSTRAINT "FeedbackThread_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedbackMessage" ADD CONSTRAINT "FeedbackMessage_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "FeedbackThread"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedbackMessage" ADD CONSTRAINT "FeedbackMessage_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
