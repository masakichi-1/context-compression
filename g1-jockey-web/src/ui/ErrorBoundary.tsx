import { Component, type ReactNode } from 'react';

/** Shows what went wrong instead of a white page (a phone has no console), with a way to start again. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div role="alert" style={{ padding: 16, font: '14px/1.5 sans-serif', color: '#222', background: '#fff', minHeight: '100vh' }}>
        <h2 style={{ marginTop: 0 }}>問題が起きました</h2>
        <p>画面を作れませんでした。下の文を教えてもらえると直せます。</p>
        <pre data-testid="error-text" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all', background: '#f3f3f3', padding: 8, fontSize: 12 }}>{`${error.name}: ${error.message}\n${(error.stack ?? '').split('\n').slice(1, 6).join('\n')}`}</pre>
        <button onClick={() => location.reload()} style={{ padding: '10px 16px', fontSize: 16 }}>
          もう一度読み込む
        </button>
      </div>
    );
  }
}
