// =============================================================================
// PageWhisper — HTML Cleaner Tests
// =============================================================================

import { describe, it, expect } from 'vitest';
import { cleanHTML, buildCleanedComponent } from '../../src/core/cleaner/htmlCleaner';
import type { ExtractedComponent } from '../../src/core/types';

describe('HTMLCleaner', () => {
  describe('cleanHTML', () => {
    it('removes script tags', () => {
      const input = '<div><script>alert("xss")</script><p>Content</p></div>';
      const { html } = cleanHTML(input);
      expect(html).not.toContain('<script>');
      expect(html).toContain('<p>Content</p>');
    });

    it('removes style tags', () => {
      const input = '<div><style>.foo { color: red; }</style><p>Text</p></div>';
      const { html } = cleanHTML(input);
      expect(html).not.toContain('<style>');
      expect(html).toContain('<p>Text</p>');
    });

    it('removes event handlers', () => {
      const input = '<button onclick="alert(1)" onmouseover="hover()">Click</button>';
      const { html, stats } = cleanHTML(input);
      expect(html).not.toContain('onclick');
      expect(html).not.toContain('onmouseover');
      expect(stats.removedEventHandlers).toBe(2);
    });

    it('removes dangerous attributes', () => {
      const input = '<iframe srcdoc="<script>alert(1)</script>"></iframe>';
      const { html, stats } = cleanHTML(input);
      expect(html).not.toContain('srcdoc');
      expect(stats.removedAttributes).toContain('srcdoc');
    });

    it('removes inline style attribute', () => {
      const input = '<div style="color: red; font-size: 16px;">Text</div>';
      const { html } = cleanHTML(input);
      expect(html).not.toContain('style=');
    });

    it('removes auto-generated React IDs', () => {
      const input = '<div id=":r1:">Content</div>';
      const { html } = cleanHTML(input);
      expect(html).not.toContain('id=":r1:"');
    });

    it('preserves stable IDs', () => {
      const input = '<div id="main-content">Content</div>';
      const { html } = cleanHTML(input);
      expect(html).toContain('id="main-content"');
    });

    it('resolves relative URLs when baseUrl provided', () => {
      const input = '<a href="/page">Link</a><img src="/image.png" />';
      const { html, stats } = cleanHTML(input, { baseUrl: 'https://example.com' });
      expect(html).toContain('href="https://example.com/page"');
      expect(html).toContain('src="https://example.com/image.png"');
      expect(stats.resolvedUrls).toBe(2);
    });

    it('preserves absolute URLs', () => {
      const input = '<a href="https://other.com/page">Link</a>';
      const { html } = cleanHTML(input, { baseUrl: 'https://example.com' });
      expect(html).toContain('href="https://other.com/page"');
    });

    it('strips HTML comments by default', () => {
      const input = '<div><!-- comment --><p>Text</p></div>';
      const { html } = cleanHTML(input);
      expect(html).not.toContain('<!--');
    });

    it('truncates long attribute values', () => {
      const longValue = 'a'.repeat(500);
      const input = `<div data-value="${longValue}">Content</div>`;
      const { html } = cleanHTML(input, { maxAttrValueLength: 100 });
      expect(html).toContain('[…truncated]');
    });

    it('normalizes whitespace', () => {
      const input = '<div>   <p>   Text   </p>    </div>';
      const { html } = cleanHTML(input);
      expect(html).not.toContain('   ');
    });

    it('strips non-structural data attributes when enabled', () => {
      const input = '<div data-testid="card" data-tracking-id="12345" data-analytics="click">Content</div>';
      const { html } = cleanHTML(input, { stripDataAttributes: true });
      expect(html).toContain('data-testid="card"');
      expect(html).not.toContain('data-tracking-id');
    });
  });

  describe('buildCleanedComponent', () => {
    const createComponent = (rawHTML: string): ExtractedComponent => ({
      id: 'test-id',
      tagName: 'div',
      selector: '[data-testid="test"]',
      attributes: { 'data-testid': 'test' },
      rawHTML,
      styles: {
        computed: {},
        inline: {},
        classNames: ['card'],
      },
      children: [],
      metadata: {
        depth: 0,
        childCount: 0,
        textLength: 10,
        selector: '[data-testid="test"]',
        xpath: '/div',
      },
    });

    it('builds a cleaned component from extracted component', () => {
      const component = createComponent('<div onclick="alert(1)">Content</div>');
      const cleaned = buildCleanedComponent(component);

      expect(cleaned.sourceId).toBe('test-id');
      expect(cleaned.sourceSelector).toBe('[data-testid="test"]');
      expect(cleaned.cleanedHTML).not.toContain('onclick');
      expect(cleaned.classNames).toEqual(['card']);
    });

    it('includes cleaning stats', () => {
      const component = createComponent('<div onclick="alert(1)" style="color:red">Content</div>');
      const cleaned = buildCleanedComponent(component);

      expect(cleaned.cleaningStats.removedEventHandlers).toBe(1);
      expect(cleaned.cleaningStats.removedAttributes).toContain('style');
    });
  });
});
