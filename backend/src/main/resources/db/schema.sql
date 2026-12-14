-- Call Infra Portal PostgreSQL 17 Schema (Idempotent)

CREATE TABLE IF NOT EXISTS users (
    id              BIGSERIAL PRIMARY KEY,
    username        VARCHAR(64)  NOT NULL UNIQUE,
    password_hash   VARCHAR(255) NOT NULL,
    display_name    VARCHAR(100) NOT NULL,
    role            VARCHAR(32)  NOT NULL DEFAULT 'ADMIN',
    is_active       BOOLEAN      NOT NULL DEFAULT TRUE,
    last_login_at   TIMESTAMPTZ,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS portal_settings (
    setting_key     VARCHAR(100) PRIMARY KEY,
    setting_value   JSONB        NOT NULL,
    updated_by      VARCHAR(64),
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cm_customers (
    id                      BIGSERIAL PRIMARY KEY,
    name                    VARCHAR(160) NOT NULL UNIQUE,
    floor                   VARCHAR(80)  NOT NULL DEFAULT '',
    agent_login_folders     JSONB        NOT NULL DEFAULT '[]'::jsonb,
    acd_position_folders    JSONB        NOT NULL DEFAULT '[]'::jsonb,
    agent_dn_folders        JSONB        NOT NULL DEFAULT '[]'::jsonb,
    place_folders           JSONB        NOT NULL DEFAULT '[]'::jsonb,
    rsi_folders             JSONB        NOT NULL DEFAULT '[]'::jsonb,
    use_vqueue              BOOLEAN      NOT NULL DEFAULT FALSE,
    use_ivr                 BOOLEAN      NOT NULL DEFAULT FALSE,
    note                    TEXT         NOT NULL DEFAULT '',
    created_at              TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cm_oxe_presets (
    id              BIGSERIAL PRIMARY KEY,
    customer_id     BIGINT       NOT NULL REFERENCES cm_customers(id) ON DELETE CASCADE,
    sort_order      INT          NOT NULL DEFAULT 0,
    label           TEXT         NOT NULL DEFAULT '',
    entity_no       VARCHAR(64)  NOT NULL DEFAULT '',
    entity_name     VARCHAR(160) NOT NULL DEFAULT '',
    agent_pg        VARCHAR(64)  NOT NULL DEFAULT '',
    sample_ext      VARCHAR(64)  NOT NULL DEFAULT '',
    sample_login_id VARCHAR(64)  NOT NULL DEFAULT '',
    source          VARCHAR(80)  NOT NULL DEFAULT '',
    dn_range        TEXT         NOT NULL DEFAULT '',
    cti_range       TEXT         NOT NULL DEFAULT '',
    note            TEXT         NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_cm_oxe_presets_customer ON cm_oxe_presets(customer_id, sort_order);

CREATE TABLE IF NOT EXISTS dialplan_centers (
    id                  BIGSERIAL PRIMARY KEY,
    center_key          VARCHAR(160) NOT NULL UNIQUE,
    sort_order          INT          NOT NULL DEFAULT 0,
    status              VARCHAR(16)  NOT NULL DEFAULT 'active',
    location            VARCHAR(80)  NOT NULL DEFAULT '',
    project             VARCHAR(200) NOT NULL,
    cm_customer_name    VARCHAR(160) NOT NULL DEFAULT '',
    source_sheet        VARCHAR(80)  NOT NULL DEFAULT 'Dial-Plan',
    use_vqueue          BOOLEAN      NOT NULL DEFAULT FALSE,
    use_ivr             BOOLEAN      NOT NULL DEFAULT FALSE,
    ap_url              TEXT         NOT NULL DEFAULT '',
    closed_at           VARCHAR(32)  NOT NULL DEFAULT '',
    notes               TEXT         NOT NULL DEFAULT '',
    updated_by          VARCHAR(64)  NOT NULL DEFAULT '',
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_dialplan_centers_status ON dialplan_centers(status, sort_order);
CREATE INDEX IF NOT EXISTS idx_dialplan_centers_cm_name ON dialplan_centers(cm_customer_name);

CREATE TABLE IF NOT EXISTS dialplan_lines (
    id                  BIGSERIAL PRIMARY KEY,
    center_id           BIGINT NOT NULL REFERENCES dialplan_centers(id) ON DELETE CASCADE,
    line_order          INT    NOT NULL DEFAULT 0,
    sub_task            TEXT   NOT NULL DEFAULT '',
    main_number         TEXT   NOT NULL DEFAULT '',
    carrier             TEXT   NOT NULL DEFAULT '',
    owner_name          TEXT   NOT NULL DEFAULT '',
    incoming_number     TEXT   NOT NULL DEFAULT '',
    inbound_rsi         TEXT   NOT NULL DEFAULT '',
    ivr_pds_channel     TEXT   NOT NULL DEFAULT '',
    ivr_fw_pilot        TEXT   NOT NULL DEFAULT '',
    agent_transfer_rsi  TEXT   NOT NULL DEFAULT '',
    agent_pilot         TEXT   NOT NULL DEFAULT '',
    agent_queue         TEXT   NOT NULL DEFAULT '',
    agent_pg            TEXT   NOT NULL DEFAULT '',
    phone_ext           TEXT   NOT NULL DEFAULT '',
    login_id            TEXT   NOT NULL DEFAULT '',
    call_type           TEXT   NOT NULL DEFAULT '',
    entity_no           TEXT   NOT NULL DEFAULT '',
    trunk_group_no      TEXT   NOT NULL DEFAULT '',
    test_ivr_dn         TEXT   NOT NULL DEFAULT '',
    note                TEXT   NOT NULL DEFAULT '',
    legacy_ivr_rsi      TEXT   NOT NULL DEFAULT '',
    legacy_ivr_pilot    TEXT   NOT NULL DEFAULT '',
    legacy_ivr_queue    TEXT   NOT NULL DEFAULT '',
    legacy_ivr_pg       TEXT   NOT NULL DEFAULT '',
    legacy_rsi_note     TEXT   NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_dialplan_lines_center ON dialplan_lines(center_id, line_order);

CREATE TABLE IF NOT EXISTS dialplan_pri_trunks (
    id                  BIGSERIAL PRIMARY KEY,
    sort_order          INT  NOT NULL DEFAULT 0,
    board_slot          TEXT NOT NULL DEFAULT '',
    logical             TEXT NOT NULL DEFAULT '',
    tg_new              TEXT NOT NULL DEFAULT '',
    status              TEXT NOT NULL DEFAULT '',
    center_name         TEXT NOT NULL DEFAULT '',
    trunk_group_name    TEXT NOT NULL DEFAULT '',
    did_range           TEXT NOT NULL DEFAULT '',
    carrier             TEXT NOT NULL DEFAULT '',
    did_dod             TEXT NOT NULL DEFAULT '',
    subscriber_no       TEXT NOT NULL DEFAULT '',
    relay_no            TEXT NOT NULL DEFAULT '',
    opened_date         TEXT NOT NULL DEFAULT '',
    note                TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS dialplan_entities (
    id          BIGSERIAL PRIMARY KEY,
    sort_order  INT  NOT NULL DEFAULT 0,
    entity_no   TEXT NOT NULL DEFAULT '',
    entity_name TEXT NOT NULL DEFAULT '',
    disc_num    TEXT NOT NULL DEFAULT '',
    note        TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS dialplan_ip_ivr_channels (
    id            BIGSERIAL PRIMARY KEY,
    sort_order    INT  NOT NULL DEFAULT 0,
    device_name   TEXT NOT NULL DEFAULT '',
    ivr_dn        TEXT NOT NULL DEFAULT '',
    channel_count TEXT NOT NULL DEFAULT '',
    center_name   TEXT NOT NULL DEFAULT '',
    note          TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS dialplan_gpa_boards (
    id             BIGSERIAL PRIMARY KEY,
    sort_order     INT  NOT NULL DEFAULT 0,
    board_location TEXT NOT NULL DEFAULT '',
    remaining_time TEXT NOT NULL DEFAULT '',
    note           TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS dialplan_dvg_prompts (
    id           BIGSERIAL PRIMARY KEY,
    sort_order   INT  NOT NULL DEFAULT 0,
    band         TEXT NOT NULL DEFAULT '',
    category     TEXT NOT NULL DEFAULT '',
    sub_category TEXT NOT NULL DEFAULT '',
    content      TEXT NOT NULL DEFAULT '',
    dvg_no       TEXT NOT NULL DEFAULT '',
    duration_sec TEXT NOT NULL DEFAULT '',
    board        TEXT NOT NULL DEFAULT '',
    note         TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS dialplan_pbx_hardware (
    id          BIGSERIAL PRIMARY KEY,
    sort_order  INT  NOT NULL DEFAULT 0,
    pbx_set     TEXT NOT NULL DEFAULT '',
    board_slot  TEXT NOT NULL DEFAULT '',
    board_name  TEXT NOT NULL DEFAULT '',
    ip_address  TEXT NOT NULL DEFAULT '',
    mac_address TEXT NOT NULL DEFAULT '',
    note        TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS dialplan_mdf_blocks (
    id         BIGSERIAL PRIMARY KEY,
    sort_order INT   NOT NULL DEFAULT 0,
    section    TEXT  NOT NULL DEFAULT '',
    row_index  INT   NOT NULL DEFAULT 0,
    cells      JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS dialplan_backups (
    id          BIGSERIAL PRIMARY KEY,
    backup_name VARCHAR(160) NOT NULL UNIQUE,
    reason      VARCHAR(64)  NOT NULL DEFAULT 'SAVE',
    payload     JSONB        NOT NULL,
    size_bytes  BIGINT       NOT NULL DEFAULT 0,
    created_by  VARCHAR(64)  NOT NULL DEFAULT 'system',
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_dialplan_backups_created ON dialplan_backups(created_at DESC);
ALTER TABLE dialplan_backups ADD COLUMN IF NOT EXISTS memo TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS config_snapshots (
    id                      VARCHAR(80) PRIMARY KEY,
    label                   TEXT        NOT NULL DEFAULT '',
    snapshot_kind           VARCHAR(16) NOT NULL DEFAULT 'MANUAL',
    endpoint                TEXT        NOT NULL DEFAULT '',
    customer_scope          TEXT        NOT NULL DEFAULT '전체',
    include_groups_scripts  BOOLEAN     NOT NULL DEFAULT TRUE,
    total_objects           INT         NOT NULL DEFAULT 0,
    counts_by_category      JSONB       NOT NULL DEFAULT '{}'::jsonb,
    size_bytes              BIGINT      NOT NULL DEFAULT 0,
    created_by              VARCHAR(64) NOT NULL DEFAULT 'system',
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_config_snapshots_created ON config_snapshots(created_at DESC);

CREATE TABLE IF NOT EXISTS config_snapshot_records (
    id                BIGSERIAL PRIMARY KEY,
    snapshot_id       VARCHAR(80) NOT NULL REFERENCES config_snapshots(id) ON DELETE CASCADE,
    identity_key      TEXT        NOT NULL,
    category          VARCHAR(64) NOT NULL,
    natural_key       TEXT        NOT NULL DEFAULT '',
    dbid              INT,
    switch_name       VARCHAR(80) NOT NULL DEFAULT '',
    customer_inferred TEXT        NOT NULL DEFAULT '',
    folder_path       TEXT        NOT NULL DEFAULT '',
    name              TEXT        NOT NULL DEFAULT '',
    state             VARCHAR(32) NOT NULL DEFAULT '',
    fields            JSONB       NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_snap_rec_snap_cat ON config_snapshot_records(snapshot_id, category);
CREATE INDEX IF NOT EXISTS idx_snap_rec_snap_key ON config_snapshot_records(snapshot_id, identity_key);

CREATE TABLE IF NOT EXISTS audit_logs (
    id                BIGSERIAL PRIMARY KEY,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    operator_username VARCHAR(64) NOT NULL,
    action            VARCHAR(32) NOT NULL,
    target            VARCHAR(32) NOT NULL,
    object_type       VARCHAR(64) NOT NULL DEFAULT '',
    object_name       TEXT        NOT NULL DEFAULT '',
    customer          TEXT        NOT NULL DEFAULT '',
    folder_path       TEXT        NOT NULL DEFAULT '',
    detail            TEXT        NOT NULL DEFAULT '',
    metadata          JSONB       NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_operator ON audit_logs(operator_username, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_target_action ON audit_logs(target, action, created_at DESC);

CREATE TABLE IF NOT EXISTS user_preferences (
    username        VARCHAR(64) PRIMARY KEY,
    prefs_json      JSONB       NOT NULL DEFAULT '{}'::jsonb,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS assigned_customers JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE dialplan_centers ADD COLUMN IF NOT EXISTS profile_ext   VARCHAR(64) NOT NULL DEFAULT '';
ALTER TABLE dialplan_centers ADD COLUMN IF NOT EXISTS profile_login VARCHAR(64) NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS restrict_to_assigned BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS allow_agent_group BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS allow_ap_info BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS allow_unused_read BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_attempts INT NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS delete_scheduled_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_by VARCHAR(64) NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS permission_overrides JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE users ADD COLUMN IF NOT EXISTS affiliation_major_id VARCHAR(64) NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS affiliation_sub_id VARCHAR(64) NOT NULL DEFAULT '';
ALTER TABLE config_snapshots ADD COLUMN IF NOT EXISTS snapshot_kind VARCHAR(16) NOT NULL DEFAULT 'MANUAL';
CREATE INDEX IF NOT EXISTS idx_config_snapshots_kind_created ON config_snapshots(snapshot_kind, created_at DESC);

CREATE TABLE IF NOT EXISTS person_edit_requests (
    id                BIGSERIAL PRIMARY KEY,
    requester_user    VARCHAR(64)  NOT NULL,
    requester_name    VARCHAR(100) NOT NULL DEFAULT '',
    customer_name     VARCHAR(160) NOT NULL,
    allowed_fields    JSONB        NOT NULL DEFAULT '["firstName","userName"]'::jsonb,
    reason            TEXT         NOT NULL DEFAULT '',
    requested_minutes INT          NOT NULL DEFAULT 30,
    status            VARCHAR(24)  NOT NULL DEFAULT 'PENDING',
    reviewed_by       VARCHAR(64)  NOT NULL DEFAULT '',
    review_note       TEXT         NOT NULL DEFAULT '',
    granted_minutes   INT,
    granted_at        TIMESTAMPTZ,
    expires_at        TIMESTAMPTZ,
    revoked_at        TIMESTAMPTZ,
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_person_edit_req_status ON person_edit_requests(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_person_edit_req_user_cust ON person_edit_requests(requester_user, customer_name, status);

CREATE TABLE IF NOT EXISTS resource_activity_summary (
    id                BIGSERIAL PRIMARY KEY,
    resource_type     VARCHAR(24)  NOT NULL,
    customer_name     VARCHAR(160) NOT NULL DEFAULT '',
    resource_key      VARCHAR(160) NOT NULL,
    display_name      VARCHAR(200) NOT NULL DEFAULT '',
    ext_num           VARCHAR(64)  NOT NULL DEFAULT '',
    cti_login_id      VARCHAR(64)  NOT NULL DEFAULT '',
    ap_agent_id       VARCHAR(120) NOT NULL DEFAULT '',
    person_emp_id     VARCHAR(120) NOT NULL DEFAULT '',
    person_username   VARCHAR(120) NOT NULL DEFAULT '',
    sources           JSONB        NOT NULL DEFAULT '[]'::jsonb,
    last_rec_at       TIMESTAMPTZ,
    rec_count_window  INT          NOT NULL DEFAULT 0,
    last_ap_login_at  TIMESTAMPTZ,
    ap_login_window   INT          NOT NULL DEFAULT 0,
    last_cti_seen_at  TIMESTAMPTZ,
    last_active_at    TIMESTAMPTZ,
    first_seen_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    UNIQUE (resource_type, customer_name, resource_key)
);
CREATE INDEX IF NOT EXISTS idx_res_act_type_active ON resource_activity_summary(resource_type, last_active_at ASC NULLS FIRST);
CREATE INDEX IF NOT EXISTS idx_res_act_cust ON resource_activity_summary(customer_name, resource_type);
CREATE INDEX IF NOT EXISTS idx_res_act_ext ON resource_activity_summary(ext_num);
CREATE INDEX IF NOT EXISTS idx_res_act_ap ON resource_activity_summary(ap_agent_id);
CREATE INDEX IF NOT EXISTS idx_res_act_emp ON resource_activity_summary(person_emp_id);

CREATE TABLE IF NOT EXISTS resource_activity_sync_runs (
    id                BIGSERIAL PRIMARY KEY,
    sync_mode         VARCHAR(32)  NOT NULL,
    triggered_by      VARCHAR(64)  NOT NULL DEFAULT 'scheduler',
    started_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    finished_at       TIMESTAMPTZ,
    status            VARCHAR(24)  NOT NULL DEFAULT 'RUNNING',
    recsee_exts_count INT          NOT NULL DEFAULT 0,
    ap_centers_ok     INT          NOT NULL DEFAULT 0,
    ap_centers_skip   INT          NOT NULL DEFAULT 0,
    ap_centers_err    INT          NOT NULL DEFAULT 0,
    ap_agents_count   INT          NOT NULL DEFAULT 0,
    stat_agents_count INT          NOT NULL DEFAULT 0,
    total_resources   INT          NOT NULL DEFAULT 0,
    summary           TEXT         NOT NULL DEFAULT '',
    details           JSONB        NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_res_sync_runs_started ON resource_activity_sync_runs(started_at DESC);

CREATE TABLE IF NOT EXISTS usage_daily_summary (
    id                BIGSERIAL PRIMARY KEY,
    usage_date        DATE         NOT NULL,
    username          VARCHAR(64)  NOT NULL,
    display_name      VARCHAR(100) NOT NULL DEFAULT '',
    user_role         VARCHAR(32)  NOT NULL DEFAULT 'STAFF',
    mode              VARCHAR(32)  NOT NULL,
    customer_name     VARCHAR(160) NOT NULL DEFAULT '',
    active_seconds    INT          NOT NULL DEFAULT 0,
    heartbeat_count   INT          NOT NULL DEFAULT 0,
    stream_ok_count   INT          NOT NULL DEFAULT 0,
    stream_err_count  INT          NOT NULL DEFAULT 0,
    hour_mask         INT          NOT NULL DEFAULT 0,
    first_seen_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    last_seen_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    UNIQUE (usage_date, username, mode, customer_name)
);
CREATE INDEX IF NOT EXISTS idx_usage_daily_date_role ON usage_daily_summary(usage_date DESC, user_role);
CREATE INDEX IF NOT EXISTS idx_usage_daily_user_date ON usage_daily_summary(username, usage_date DESC);

CREATE TABLE IF NOT EXISTS usage_feature_events (
    id                BIGSERIAL PRIMARY KEY,
    usage_date        DATE         NOT NULL,
    username          VARCHAR(64)  NOT NULL,
    display_name      VARCHAR(100) NOT NULL DEFAULT '',
    user_role         VARCHAR(32)  NOT NULL DEFAULT 'STAFF',
    category          VARCHAR(32)  NOT NULL,
    event_type        VARCHAR(64)  NOT NULL,
    target_key        VARCHAR(120) NOT NULL DEFAULT '',
    customer_name     VARCHAR(160) NOT NULL DEFAULT '',
    event_count       INT          NOT NULL DEFAULT 1,
    last_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    UNIQUE (usage_date, username, category, event_type, target_key, customer_name)
);
CREATE INDEX IF NOT EXISTS idx_usage_feat_date_role ON usage_feature_events(usage_date DESC, user_role);
CREATE INDEX IF NOT EXISTS idx_usage_feat_cat_type ON usage_feature_events(category, event_type, usage_date DESC);


