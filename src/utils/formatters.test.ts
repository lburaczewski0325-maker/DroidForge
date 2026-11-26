import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatBytes,
  formatProfileLabel,
  isValidAndroidPackageName,
} from './formatters';

test('formatBytes formats bytes, kilobytes, and megabytes cleanly', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(2 * 1024 * 1024), '2.00 MB');
});

test('isValidAndroidPackageName validates reverse-DNS identifiers', () => {
  assert.equal(isValidAndroidPackageName('com.droidforge.app'), true);
  assert.equal(isValidAndroidPackageName('org.example.sub_app2'), true);
  assert.equal(isValidAndroidPackageName('singleword'), false);
  assert.equal(isValidAndroidPackageName('123.invalid.pkg'), false);
});

test('formatProfileLabel returns human-readable Android & Samsung labels', () => {
  assert.match(formatProfileLabel('android-16-samsung'), /Android 16/);
  assert.match(formatProfileLabel('android-15-universal'), /Android 15/);
});
