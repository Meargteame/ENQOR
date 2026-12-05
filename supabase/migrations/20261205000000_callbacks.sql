-- Module 2 — Missed-call recovery: callback tasks with attempt tracking.
alter table public.tasks
  add column source text not null default 'manual',          -- manual | missed_call
  add column call_id uuid references public.calls(id) on delete set null,
  add column attempts int not null default 0,                -- call attempts logged against this task
  add column last_attempt_at timestamptz,
  add column last_outcome text;                              -- reached | voicemail | no_answer

alter table public.calls
  add column first_callback_at timestamptz,                  -- first time staff tried to call back
  add column callback_attempts int not null default 0;

create index tasks_open_callback_idx on public.tasks(lead_id) where done_at is null and kind = 'call_back';
