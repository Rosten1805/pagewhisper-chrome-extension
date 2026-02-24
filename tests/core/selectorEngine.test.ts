// =============================================================================
// PageWhisper — Selector Engine Tests
// =============================================================================

import { describe, it, expect } from 'vitest';
import { generateSelector, generateSelectorWithMeta } from '../../src/core/extractor/selectorEngine';
import type { SerializedNode } from '../../src/core/types';

describe('SelectorEngine', () => {
  // Helper to create a minimal SerializedNode
  const createNode = (
    tagName: string,
    attributes: Record<string, string> = {},
    children: SerializedNode[] = [],
  ): SerializedNode => ({
    tagName,
    attributes,
    children,
    computedStyles: {},
    textContent: '',
    xpath: `/${tagName.toLowerCase()}`,
  });

  describe('generateSelector', () => {
    it('prefers data-testid attribute', () => {
      const node = createNode('div', { 'data-testid': 'submit-button' });
      expect(generateSelector(node)).toBe('[data-testid="submit-button"]');
    });

    it('prefers data-cy attribute', () => {
      const node = createNode('button', { 'data-cy': 'login-btn' });
      expect(generateSelector(node)).toBe('[data-cy="login-btn"]');
    });

    it('uses stable id when no test hooks', () => {
      const node = createNode('input', { id: 'email-input' });
      expect(generateSelector(node)).toBe('#email-input');
    });

    it('rejects unstable React useId patterns', () => {
      const node = createNode('div', { id: ':r1:' });
      // Should fall back to tag name since :r1: is unstable
      expect(generateSelector(node)).toBe('div');
    });

    it('rejects unstable Ember IDs', () => {
      const node = createNode('div', { id: 'ember123' });
      expect(generateSelector(node)).toBe('div');
    });

    it('rejects UUID-style IDs', () => {
      const node = createNode('div', { id: '550e8400-e29b-41d4-a716-446655440000' });
      expect(generateSelector(node)).toBe('div');
    });

    it('uses aria-label when available', () => {
      const node = createNode('button', { 'aria-label': 'Submit form' });
      expect(generateSelector(node)).toBe('button[aria-label="Submit form"]');
    });

    it('filters out Tailwind utility classes', () => {
      const node = createNode('div', {
        class: 'flex items-center justify-center p-4 bg-blue-500 card-container',
      });
      // Should keep 'card-container' but filter out utility classes
      expect(generateSelector(node)).toBe('div.card-container');
    });

    it('falls back to tag name when no stable selector available', () => {
      const node = createNode('span', { class: 'p-4 m-2 text-lg' });
      expect(generateSelector(node)).toBe('span');
    });
  });

  describe('generateSelectorWithMeta', () => {
    it('returns strategy and stability score', () => {
      const node = createNode('div', { 'data-testid': 'card' });
      const result = generateSelectorWithMeta(node);

      expect(result.selector).toBe('[data-testid="card"]');
      expect(result.strategy).toBe('data-testid');
      expect(result.stability).toBe(95);
    });

    it('reports id strategy with high stability', () => {
      const node = createNode('div', { id: 'main-content' });
      const result = generateSelectorWithMeta(node);

      expect(result.strategy).toBe('id');
      expect(result.stability).toBe(90);
    });

    it('reports low stability for tag-only fallback', () => {
      const node = createNode('div');
      const result = generateSelectorWithMeta(node);

      expect(result.strategy).toBe('tag-only');
      expect(result.stability).toBeLessThanOrEqual(20);
    });
  });

  describe('attribute escaping', () => {
    it('escapes quotes in attribute values', () => {
      const node = createNode('div', { 'data-testid': 'button "submit"' });
      expect(generateSelector(node)).toBe('[data-testid="button \\"submit\\""]');
    });

    it('escapes backslashes in attribute values', () => {
      const node = createNode('div', { 'data-testid': 'path\\to\\element' });
      expect(generateSelector(node)).toBe('[data-testid="path\\\\to\\\\element"]');
    });
  });
});
