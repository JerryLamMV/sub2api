-- One-time privacy reset. Existing redacted previews and audit decisions are retained.
UPDATE prompt_audit_events SET full_prompt = '' WHERE full_prompt <> '';
