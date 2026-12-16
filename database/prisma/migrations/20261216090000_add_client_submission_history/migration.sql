-- CreateTable
CREATE TABLE "ClientSubmissionRecord" (
    "id" TEXT NOT NULL,
    "sourceFile" TEXT NOT NULL,
    "sourceSheet" TEXT NOT NULL,
    "sourceRow" INTEGER NOT NULL,
    "serialNo" INTEGER,
    "submittedOn" DATE,
    "dateRaw" TEXT,
    "dateIssue" TEXT,
    "vendor" TEXT NOT NULL,
    "clientRaw" TEXT,
    "client" TEXT,
    "intermediary" TEXT,
    "jobTitle" TEXT NOT NULL,
    "roleFamily" TEXT NOT NULL,
    "seniority" TEXT NOT NULL,
    "locationRaw" TEXT,
    "city" TEXT,
    "state" TEXT,
    "region" TEXT,
    "country" TEXT,
    "workMode" TEXT NOT NULL,
    "consultantName" TEXT,
    "rateRaw" TEXT,
    "rateAmount" DOUBLE PRECISION,
    "taxTerm" TEXT,
    "feedbackRaw" TEXT,
    "outcome" TEXT NOT NULL,
    "recruiterName" TEXT,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClientSubmissionRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ClientSubmissionRecord_submittedOn_idx" ON "ClientSubmissionRecord"("submittedOn");

-- CreateIndex
CREATE INDEX "ClientSubmissionRecord_vendor_idx" ON "ClientSubmissionRecord"("vendor");

-- CreateIndex
CREATE INDEX "ClientSubmissionRecord_client_idx" ON "ClientSubmissionRecord"("client");

-- CreateIndex
CREATE UNIQUE INDEX "ClientSubmissionRecord_sourceFile_sourceSheet_sourceRow_key" ON "ClientSubmissionRecord"("sourceFile", "sourceSheet", "sourceRow");

