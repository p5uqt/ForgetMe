CREATE TABLE settings(id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL);
CREATE TABLE exclusions(path TEXT PRIMARY KEY);
CREATE TABLE scans(id INTEGER PRIMARY KEY, at INTEGER, files INTEGER, bytes INTEGER, errors INTEGER, elapsed REAL, scope TEXT);
CREATE TABLE directories(id INTEGER PRIMARY KEY, path BLOB UNIQUE, display TEXT, parent INTEGER, root TEXT, size INTEGER DEFAULT 0, empty INTEGER DEFAULT 0);
CREATE INDEX dir_parent ON directories(parent,size);
CREATE TABLE files(
 id INTEGER PRIMARY KEY AUTOINCREMENT, path BLOB NOT NULL UNIQUE, display TEXT, name TEXT, dir INTEGER, root TEXT, disk TEXT,
 ext TEXT, kind TEXT, size INTEGER, allocated INTEGER, links INTEGER, identity TEXT, stamp TEXT,
 modified INTEGER, created INTEGER, accessed INTEGER, download INTEGER, temp INTEGER, build INTEGER,
 version TEXT, newer INTEGER DEFAULT 0, copies INTEGER DEFAULT 0, score INTEGER DEFAULT 0, factors TEXT DEFAULT '{}', scan INTEGER, first_seen INTEGER);
CREATE INDEX by_size ON files(size,identity);
CREATE INDEX by_dir ON files(dir,size);
CREATE INDEX by_score ON files(score DESC,size DESC);
CREATE INDEX by_kind ON files(kind);
CREATE INDEX by_date ON files(modified);
CREATE INDEX by_version ON files(version,modified);
CREATE INDEX by_scan ON files(scan);
CREATE TABLE checksums(file INTEGER PRIMARY KEY,stamp TEXT,sample TEXT,hash TEXT,visual TEXT);
CREATE INDEX by_hash ON checksums(hash);
CREATE INDEX by_sample ON checksums(sample);
CREATE TABLE duplicates(file INTEGER PRIMARY KEY,hash TEXT);
CREATE INDEX dup_group ON duplicates(hash);
CREATE TABLE similar(file INTEGER PRIMARY KEY, cluster TEXT);
CREATE TABLE projects(path TEXT PRIMARY KEY,name TEXT,kind TEXT,size INTEGER,deps INTEGER,build INTEGER,modified INTEGER,git INTEGER,dirty TEXT);
CREATE TABLE decisions(file INTEGER PRIMARY KEY,action TEXT,at INTEGER,until INTEGER,session INTEGER);
CREATE VIEW favorites AS SELECT * FROM decisions WHERE action='favorite';
CREATE VIEW deferred AS SELECT * FROM decisions WHERE action='later';
CREATE VIEW capsules AS SELECT * FROM decisions WHERE action='capsule';
CREATE TABLE history(id INTEGER PRIMARY KEY,at INTEGER,action TEXT,file INTEGER,path TEXT,size INTEGER,kind TEXT,previous TEXT,undone INTEGER DEFAULT 0,session INTEGER,token TEXT,stamp TEXT,raw BLOB);
CREATE INDEX hist_time ON history(at);
CREATE TABLE statistics(id INTEGER PRIMARY KEY,at INTEGER,capacity INTEGER,free INTEGER,downloads INTEGER,groups_json TEXT,scope TEXT);
CREATE TABLE sessions(id INTEGER PRIMARY KEY,started INTEGER,seconds INTEGER DEFAULT 0,ended INTEGER,mode TEXT,target INTEGER,limit_s INTEGER);
CREATE TABLE queue(file INTEGER PRIMARY KEY,position INTEGER);
CREATE TABLE preferences(kind TEXT PRIMARY KEY,weight INTEGER);
PRAGMA user_version=1;
