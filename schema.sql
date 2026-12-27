CREATE TABLE IF NOT EXISTS events(bucket INTEGER, client TEXT, target TEXT, prediction TEXT, reason TEXT, PRIMARY KEY(bucket,client,target));
CREATE INDEX IF NOT EXISTS model_time ON events(target,bucket);
CREATE TABLE IF NOT EXISTS resets(id TEXT PRIMARY KEY, time INTEGER, kind TEXT, url TEXT);
CREATE TABLE IF NOT EXISTS refresh(id INTEGER PRIMARY KEY, bucket INTEGER, success INTEGER);
CREATE TABLE IF NOT EXISTS snapshots(target TEXT, hours INTEGER, stamp INTEGER, n INTEGER, hits INTEGER, PRIMARY KEY(target,hours,stamp));
CREATE TABLE IF NOT EXISTS manual_checks(bucket INTEGER, client TEXT, target TEXT, prediction TEXT, reason TEXT, PRIMARY KEY(bucket,client,target));
CREATE INDEX IF NOT EXISTS manual_model_time ON manual_checks(target,bucket);
CREATE TABLE IF NOT EXISTS self_reports(bucket INTEGER NOT NULL,target TEXT NOT NULL,unrouted INTEGER NOT NULL CHECK(unrouted IN (0,1)),PRIMARY KEY(bucket,target));
CREATE TABLE IF NOT EXISTS family_snapshots(target TEXT, hours INTEGER, stamp INTEGER, n INTEGER, hits INTEGER, PRIMARY KEY(target,hours,stamp));
