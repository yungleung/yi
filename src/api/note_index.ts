/**
 * The workspace note-source snapshot, as the Rust index returns it.
 *
 * May import: the app command seam. Upholds: the page does not walk the workspace itself.
 */

import { invoke } from '@tauri-apps/api/core';
import type { WorkspaceNoteSnapshot } from '../contracts';

/** Reads one bounded workspace snapshot through the native command. */
export async function readWorkspaceNoteSources(
  workspace: string
): Promise<WorkspaceNoteSnapshot> {
  return await invoke<WorkspaceNoteSnapshot>('read_workspace_note_sources', {
    workspace
  });
}
