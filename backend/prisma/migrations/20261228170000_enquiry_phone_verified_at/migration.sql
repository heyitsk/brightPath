-- D-300: when the student proved the number is theirs with a code sent by SMS. Null = never checked
-- (every enquiry so far, and every form other than the College Finder's unlock form).
ALTER TABLE "enquiries" ADD COLUMN "phoneVerifiedAt" TIMESTAMP(3);
