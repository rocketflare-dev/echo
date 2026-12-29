ALTER TABLE "messaging_messages" ADD COLUMN "echo_spent" jsonb;--> statement-breakpoint
-- The answers there already, where the run and what it spent are still kept.
UPDATE "messaging_messages" m
SET "echo_spent" = jsonb_build_object('tokens', s.tokens, 'costMicrocents', s.cost)
FROM (
  SELECT r.tenant_id, r.input->>'messageId' AS question_id,
    sum(u.input_tokens + u.output_tokens + u.cache_read_tokens + u.cache_write_tokens)::bigint AS tokens,
    sum(u.cost_microcents)::bigint AS cost
  FROM "agent_runs" r
  JOIN "ai_usage" u ON u.agent_run_id = r.id AND u.tenant_id = r.tenant_id
  WHERE r.agent_key = 'messaging.echo'
  GROUP BY 1, 2
) s
WHERE m.tenant_id = s.tenant_id AND m.echo_question_id::text = s.question_id
  AND m.echo_state IN ('answered', 'failed', 'limit') AND m.deleted_at IS NULL AND s.tokens > 0;
