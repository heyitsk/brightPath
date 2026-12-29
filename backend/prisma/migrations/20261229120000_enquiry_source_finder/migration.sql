-- D-300: the call-back form on the College Finder page. It used to share FINDER_UNLOCK with the unlock
-- form, which can now ask for a code sent to the phone; a call-back form never does.
ALTER TYPE "EnquirySource" ADD VALUE 'FINDER';
