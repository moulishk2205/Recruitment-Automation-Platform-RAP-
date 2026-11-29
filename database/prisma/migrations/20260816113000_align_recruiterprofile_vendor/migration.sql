-- Realign RecruiterProfile with the domain entity (displayName/email/weeklyTarget/specializations).
ALTER TABLE "RecruiterProfile" DROP COLUMN "bio";
ALTER TABLE "RecruiterProfile" DROP COLUMN "specialties";
ALTER TABLE "RecruiterProfile" ADD COLUMN "displayName" TEXT NOT NULL;
ALTER TABLE "RecruiterProfile" ADD COLUMN "email" TEXT NOT NULL;
ALTER TABLE "RecruiterProfile" ADD COLUMN "specializations" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "RecruiterProfile" ADD COLUMN "weeklyTarget" INTEGER NOT NULL DEFAULT 0;

-- Realign Vendor with the domain entity (compliance timestamps + H1B sponsor/verified flags).
ALTER TABLE "Vendor" DROP COLUMN "h1bHolder";
ALTER TABLE "Vendor" ADD COLUMN "ncaSignedAt" TIMESTAMP(3);
ALTER TABLE "Vendor" ADD COLUMN "rateConfirmedAt" TIMESTAMP(3);
ALTER TABLE "Vendor" ADD COLUMN "isH1BSponsor" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Vendor" ADD COLUMN "h1bVerified" BOOLEAN NOT NULL DEFAULT false;
