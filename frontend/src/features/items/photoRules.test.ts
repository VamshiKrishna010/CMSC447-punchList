import { describe, expect, it } from 'vitest';
import type { ProjectRole } from '../../lib/types';
import { canAddMedia, canRemoveMedia, photoContentType, validatePhoto } from './photoRules';

const membership = (role: ProjectRole, is_archived = false) => ({
  id: 'P1',
  my_role: role,
  is_archived,
});
const roles: ProjectRole[] = ['admin', 'power_collaborator', 'collaborator'];

describe('Photo rules (SRS 4.6.1, 4.6.5)', () => {
  it('lets every member add photos unless the project is archived', () => {
    for (const role of roles) {
      expect(canAddMedia(membership(role))).toBe(true);
      expect(canAddMedia(membership(role, true))).toBe(false);
    }
    expect(canAddMedia(undefined)).toBe(false);
  });
  it('lets only the uploader or an Admin remove a photo', () => {
    for (const role of roles) {
      expect(canRemoveMedia(membership(role), 'marcus', 'marcus')).toBe(true);
      expect(canRemoveMedia(membership(role), 'marcus', 'dana')).toBe(role === 'admin');
    }
    expect(canRemoveMedia(membership('admin', true), 'dana', 'dana')).toBe(false);
    expect(canRemoveMedia(undefined, 'dana', 'dana')).toBe(false);
  });
  it('accepts JPEG, PNG, and HEIC (by extension when the browser gives no type)', () => {
    expect(photoContentType(new File(['x'], 'a.JPG', { type: '' }))).toBe('image/jpeg');
    expect(photoContentType(new File(['x'], 'a.heif', { type: '' }))).toBe('image/heic');
    expect(photoContentType(new File(['x'], 'a.heic', { type: 'image/heif' }))).toBe('image/heic');
    expect(photoContentType(new File(['x'], 'a.png', { type: 'image/gif' }))).toBeNull();
    expect(photoContentType(new File(['x'], 'a.webp', { type: '' }))).toBeNull();
  });
  it('rejects empty files and files over 25 MB', () => {
    const big = new File(['x'], 'big.png', { type: 'image/png' });
    Object.defineProperty(big, 'size', { value: 25 * 1024 * 1024 + 1 });
    expect(validatePhoto(big)).toMatch('larger than 25 MB');
    expect(validatePhoto(new File([], 'empty.png', { type: 'image/png' }))).toMatch('is empty');
    expect(validatePhoto(new File(['x'], 'ok.png', { type: 'image/png' }))).toBeNull();
  });
});
