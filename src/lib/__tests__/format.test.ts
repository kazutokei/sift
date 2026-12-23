import { describe, expect, it } from 'vitest';
import { getRelativeSubfolder } from '../format';

describe('format helpers', () => {
  it('enforces path separator boundary in getRelativeSubfolder', () => {
    expect(getRelativeSubfolder('C:\\Downloads\\file.png', 'C:\\Downloads')).toBeNull();
    expect(getRelativeSubfolder('C:\\Downloads\\sub\\file.png', 'C:\\Downloads')).toBe('sub');
    expect(getRelativeSubfolder('C:\\DownloadOther\\file.png', 'C:\\Download')).toBe(
      'C:\\DownloadOther',
    );
  });
});
