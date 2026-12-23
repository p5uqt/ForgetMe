CREATE INDEX queue_order ON queue(position);
CREATE INDEX decisions_action ON decisions(action);
CREATE INDEX sessions_current ON sessions(ended);
CREATE INDEX history_session ON history(session,undone);
CREATE INDEX similar_cluster ON similar(cluster);
CREATE INDEX directory_size ON directories(size);
CREATE TABLE arrivals(month TEXT,kind TEXT,n INTEGER,scope TEXT,PRIMARY KEY(month,kind,scope));
CREATE TABLE protected_copies(file INTEGER PRIMARY KEY,hash TEXT NOT NULL);
INSERT INTO protected_copies SELECT file,hash FROM duplicates JOIN decisions USING(file) WHERE action='pending';
CREATE TRIGGER protect_duplicate AFTER INSERT ON decisions WHEN NEW.action='pending'
BEGIN
 INSERT OR REPLACE INTO protected_copies SELECT file,hash FROM duplicates WHERE file=NEW.file;
END;
CREATE TRIGGER release_duplicate AFTER DELETE ON decisions
BEGIN
 DELETE FROM protected_copies WHERE file=OLD.file;
END;
PRAGMA user_version=2;
