import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ErrorBoundary } from '../../ui/ErrorBoundary';

/** A boundary that has already caught an error (what React makes of one after a render throws). */
class Caught extends ErrorBoundary {
  override state = { error: ErrorBoundary.getDerivedStateFromError(new Error('boom 123')).error };
}

describe('a crash shows its message instead of a white page', () => {
  it('turns a thrown error into state, and renders the message with a reload button', () => {
    const html = renderToStaticMarkup(createElement(Caught, null, 'child'));
    expect(html).toContain('boom 123');
    expect(html).toContain('もう一度読み込む');
    expect(html).not.toContain('>child<');
  });
  it('renders its children when nothing went wrong', () => {
    expect(renderToStaticMarkup(createElement(ErrorBoundary, null, 'child'))).toBe('child');
  });
});
