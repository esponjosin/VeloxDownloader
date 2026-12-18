# Dynamic Work-Stealing Download Motor — Design Spec

**Date:** 2026-05-19
**Scope:** Steps 1-4 (types, I/O actor, backpressure, work-stealing monitor)
**Deferred:** Gamer mode, dynamic checkpoints

## Architecture Overview

```
┌─────────────────────────────────────────────────────┐
│  Engine (monitor_and_balance_work, every 500ms)      │
│  - Scans chunks, finds slowest with >20MB remaining  │
│  - Splits at midpoint, spawns thief worker            │
└─────────────────────────────────────────────────────┘
         │ spawns / manages
         ▼
┌─────────────────────────────────────────────────────┐
│  Chunk Workers (download_chunk_dynamic, 1 per chunk) │
│  - HTTP Range requests via reqwest stream             │
│  - Reads shared end boundary (Mutex) for stealing     │
│  - Sends DiskWritePacket via bounded mpsc channel     │
│  - Suspends on backpressure (channel full)            │
└──────────────────────────┬──────────────────────────┘
                           │ tokio::sync::mpsc (cap 32)
                           ▼
┌─────────────────────────────────────────────────────┐
│  Single I/O Actor (tokio::spawn, 1 per .part file)   │
│  - Owns exclusive file handle + BufWriter (16MB)     │
│  - Seeks to offset, writes, fuses contiguous blocks   │
│  - Sequential writes → no HDD thrashing               │
└─────────────────────────────────────────────────────┘
```

## Step 1 — Concurrent Types Refactor (`task.rs`)

**ChunkInfo** changes from plain scalars to Arc-wrapped atomics:

```rust
pub struct ChunkInfo {
    pub index: usize,
    pub start: u64,
    pub end: Arc<Mutex<u64>>,        // was: u64 — now stealable
    pub downloaded: Arc<AtomicU64>,  // was: u64 — thread-safe progress
    pub completed: Arc<AtomicBool>,  // was: bool — shared completion flag
}
```

`Serialize`/`Deserialize` removed from ChunkInfo (can't derive with Arc). Separate serde struct for checkpoint persistence deferred to checkpoint migration phase.

**New type — `DiskWritePacket`:**

```rust
pub struct DiskWritePacket {
    pub offset: u64,
    pub data: Vec<u8>,
}
```

**Task state management** uses `Arc<RwLock<Vec<ChunkInfo>>>` on engine side. Chunks mutable via atomics without locking the vec.

## Step 2 — Single-Threaded I/O Actor (`io_writer.rs` — new file)

One actor per download, spawned in `start_download`. Bounded channel with capacity 32:

```rust
let (disk_tx, disk_rx) = tokio::sync::mpsc::channel::<DiskWritePacket>(32);
```

Actor loop:
1. Open `.part` file with `BufWriter::with_capacity(16MB)`
2. `while let Some(packet) = disk_rx.recv().await`
3. Contiguous block fusion: if next packet's offset == current offset + current data len, append in-memory (no extra write)
4. `writer.seek(SeekFrom::Start(packet.offset))` then `writer.write_all(&packet.data)`
5. On channel close (all senders dropped), flush and exit

## Step 3 — Backpressure Network Stream (`chunk.rs`)

**New function `download_chunk_dynamic`** replaces `download_chunk_with_progress`:

- Drops file handle ownership — receives `disk_tx: Sender<DiskWritePacket>` instead
- Before sending each received buffer, checks shared `end` boundary: if another worker shrank our range, truncate send to new boundary and exit (work was stolen)
- `disk_tx.send(packet).await` — suspends when channel full, throttles network
- Progress: `chunk_info.downloaded.fetch_add(len, Ordering::SeqCst)` and `total_downloaded.fetch_add(len, Ordering::Relaxed)`

**Speed limiting** simplified: global speed balancer (engine.rs background task) sets `speed_limit_atomic` per task; chunk workers divide by active chunk count.

## Step 4 — Work-Stealing Monitor (`engine.rs`)

**New function `monitor_and_balance_work`** added to the spawned download task after all chunk workers launch:

```
loop (every 500ms):
  1. Check pause flag — skip if paused
  2. Mark completed chunks
  3. If any chunk completed AND others are idle → find target
  4. Target = chunk with largest remaining bytes where remaining >= 20MB
  5. Split: calculate midpoint of remaining range
  6. Shrink target's end to midpoint
  7. Create thief ChunkInfo (start=midpoint, end=original_end)
  8. Push thief to active chunks vec (Arc<RwLock<Vec<ChunkInfo>>>)
  9. Spawn new download_chunk_dynamic for thief
  10. log::info! work-stealing event with byte counts
```

## Engine Changes Summary

- `start_download`: creates disk channel, spawns I/O actor, creates initial 16 chunks with dynamic types, spawns chunk workers, spawns work-stealing monitor, spawns progress monitor
- `save_checkpoint`: stores completed ranges (existing checkpoint format kept for now — migration deferred)
- `pause_download`: sets pause flag, chunks drain current buffer and exit
- Progress monitor unchanged — reads `total_downloaded` atomic and `chunk_info.downloaded` atomics

## Step 1b — Serde Bridge (`task.rs`)

ChunkInfo can't derive Serialize/Deserialize with Arc fields. Add a serializable mirror:

```rust
#[derive(Serialize, Deserialize)]
pub struct ChunkInfoSerde {
    pub index: usize,
    pub start: u64,
    pub end: u64,
    pub downloaded: u64,
    pub completed: bool,
}

impl ChunkInfo {
    pub fn to_serde(&self, end_val: u64) -> ChunkInfoSerde { ... }
}

impl CheckpointData {
    pub fn chunks_to_runtime(chunks_serde: Vec<ChunkInfoSerde>) -> Vec<ChunkInfo> { ... }
}
```

CheckpointData stores `Vec<ChunkInfoSerde>`, converts at save/load boundaries.

## Files Changed

| File | Change |
|------|--------|
| `download/task.rs` | ChunkInfo atomics, DiskWritePacket, ChunkInfoSerde, conversion helpers |
| `download/chunk.rs` | New `download_chunk_dynamic`, remove old function |
| `download/io_writer.rs` | **New file** — I/O actor |
| `download/mod.rs` | Wire io_writer module |
| `download/checkpoint.rs` | Use ChunkInfoSerde instead of ChunkInfo in CheckpointData |
| `download/engine.rs` | start_download rewrite, monitor_and_balance_work new |

## Backward Compatibility

- Existing chunk.rs `download_chunk_with_progress` removed (not used externally)
- Existing checkpoint format kept — migration to `completed_ranges` deferred to separate plan
- `DownloadTask` struct unchanged externally (serde compat preserved)
- Tauri commands in main.rs unchanged — same `add_download`, `start_download` signatures
