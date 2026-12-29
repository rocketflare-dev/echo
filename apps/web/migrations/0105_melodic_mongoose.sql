CREATE TABLE "knowledge_fact_vectors" (
	"fact_id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"words_hash" text NOT NULL,
	"embedding" vector(1024) NOT NULL,
	"embedding_model" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "knowledge_fact_vectors" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "messaging_earlier_answers" ADD COLUMN "answer_fact_id" uuid;--> statement-breakpoint
ALTER TABLE "knowledge_fact_vectors" ADD CONSTRAINT "knowledge_fact_vectors_fact_id_knowledge_facts_id_fk" FOREIGN KEY ("fact_id") REFERENCES "public"."knowledge_facts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_fact_vectors" ADD CONSTRAINT "knowledge_fact_vectors_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "knowledge_fact_vectors_tenant_idx" ON "knowledge_fact_vectors" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "knowledge_fact_vectors_embedding_idx" ON "knowledge_fact_vectors" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE POLICY "knowledge_fact_vectors_tenant_isolation" ON "knowledge_fact_vectors" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);