-- Run this script in the PostgreSQL database selected for ITFlow.
-- The application provisions the first PM on startup using environment variables.
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('PM', 'BA', 'DEV', 'TESTER')),
  password_hash TEXT NOT NULL,
  sort_id BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at BIGINT NOT NULL,
  seen_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS google_drive_sessions (
  session_hash TEXT PRIMARY KEY REFERENCES sessions(token_hash) ON DELETE CASCADE,
  state_hash TEXT NOT NULL UNIQUE,
  redirect_uri TEXT NOT NULL,
  verifier TEXT,
  flow_expires_at BIGINT NOT NULL,
  access_token TEXT,
  token_expires_at BIGINT
);

CREATE TABLE IF NOT EXISTS drive_operations (
  operation_key TEXT PRIMARY KEY,
  expires_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  "startDate" TEXT NOT NULL,
  "endDate" TEXT NOT NULL CHECK("endDate" >= "startDate"),
  "driveFolderUrl" TEXT,
  sort_id BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE
);

CREATE TABLE IF NOT EXISTS project_members (
  "projectId" TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  "userId" TEXT NOT NULL REFERENCES users(id),
  sort_id BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
  PRIMARY KEY ("projectId", "userId")
);

CREATE TABLE IF NOT EXISTS project_links (
  id TEXT PRIMARY KEY,
  "projectId" TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  sort_id BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE
);

CREATE TABLE IF NOT EXISTS phases (
  id TEXT PRIMARY KEY,
  "projectId" TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  "startDate" TEXT NOT NULL,
  "endDate" TEXT NOT NULL CHECK("endDate" >= "startDate"),
  status TEXT NOT NULL CHECK(status IN ('not_started', 'in_progress', 'completed')),
  sort_id BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
  UNIQUE (id, "projectId")
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  "projectId" TEXT NOT NULL,
  "phaseId" TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  "assigneeId" TEXT NOT NULL,
  priority TEXT NOT NULL CHECK(priority IN ('low', 'medium', 'high')),
  deadline TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('todo', 'in_progress', 'in_review', 'changes_requested', 'done')),
  "reviewNote" TEXT NOT NULL DEFAULT '',
  sort_id BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
  FOREIGN KEY ("phaseId", "projectId") REFERENCES phases(id, "projectId") ON DELETE CASCADE,
  FOREIGN KEY ("projectId", "assigneeId") REFERENCES project_members("projectId", "userId") DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE IF NOT EXISTS submissions (
  id TEXT PRIMARY KEY,
  "taskId" TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  "submittedBy" TEXT NOT NULL REFERENCES users(id),
  "submittedAt" TEXT NOT NULL,
  "driveUrl" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  note TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'link',
  "driveFileId" TEXT,
  sort_id BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE
);

CREATE TABLE IF NOT EXISTS drive_drafts (
  id TEXT PRIMARY KEY,
  "taskId" TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  "userId" TEXT NOT NULL REFERENCES users(id),
  "folderId" TEXT NOT NULL,
  "driveFileId" TEXT NOT NULL,
  "driveUrl" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  source TEXT NOT NULL CHECK(source IN ('doc', 'sheet', 'slides')),
  "submissionId" TEXT UNIQUE REFERENCES submissions(id) ON DELETE SET NULL,
  sort_id BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE
);

CREATE TABLE IF NOT EXISTS messages (
  seq INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  "projectId" TEXT REFERENCES projects(id) ON DELETE CASCADE,
  "senderId" TEXT NOT NULL REFERENCES users(id),
  "sentAt" TEXT NOT NULL,
  text TEXT NOT NULL,
  "taskId" TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  "driveUrl" TEXT,
  "fileName" TEXT,
  CHECK (("driveUrl" IS NULL) = ("fileName" IS NULL)),
  CHECK ("taskId" IS NULL OR "driveUrl" IS NULL)
);

CREATE TABLE IF NOT EXISTS sign_in_attempts (
  attempt_key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  expires_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS sign_in_attempts_expiry ON sign_in_attempts(expires_at);
CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS phase_project ON phases("projectId");
CREATE INDEX IF NOT EXISTS task_project_assignee ON tasks("projectId", "assigneeId");
CREATE INDEX IF NOT EXISTS submission_task ON submissions("taskId");
CREATE INDEX IF NOT EXISTS link_project ON project_links("projectId");
CREATE INDEX IF NOT EXISTS draft_task_user ON drive_drafts("taskId", "userId");
CREATE INDEX IF NOT EXISTS message_channel_seq ON messages("projectId", seq);
