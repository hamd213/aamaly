import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export default class ErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'Unexpected application error',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[Aamaly ErrorBoundary]', error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <main
        dir="rtl"
        style={{
          minHeight: '100dvh',
          display: 'grid',
          placeItems: 'center',
          padding: '24px',
          background: '#F8F7F4',
          color: '#2A2027',
          fontFamily: "'Cairo', system-ui, sans-serif",
        }}
      >
        <section
          role="alert"
          style={{
            width: 'min(420px, 100%)',
            padding: '28px 24px',
            borderRadius: '22px',
            background: '#fff',
            border: '1px solid #E7DFD9',
            boxShadow: '0 20px 60px rgba(45, 22, 36, 0.1)',
            textAlign: 'center',
          }}
        >
          <div style={{ fontSize: '12px', fontWeight: 800, letterSpacing: '0.12em', color: '#A77F50' }}>
            AAMALY · RECOVERY
          </div>
          <h1 style={{ margin: '10px 0 8px', fontSize: '20px', fontWeight: 800 }}>
            حدث خطأ غير متوقع في الواجهة
          </h1>
          <p style={{ margin: '0 0 18px', fontSize: '14px', lineHeight: 1.8, color: '#655862' }}>
            بياناتك المالية محفوظة بأمان ولم تتأثر. يمكنك إعادة تحميل التطبيق للمتابعة.
          </p>
          {window.location.hostname.endsWith('.vercel.app') && this.state.message && (
            <p dir="ltr" style={{ margin: '0 0 16px', padding: '10px', borderRadius: '8px', background: '#F4F1EE', color: '#49313F', fontSize: '12px', lineHeight: 1.6, textAlign: 'left', overflowWrap: 'anywhere' }}>
              Preview diagnostic: {this.state.message}
            </p>
          )}
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              width: '100%',
              minHeight: '46px',
              border: 0,
              borderRadius: '12px',
              background: 'linear-gradient(110deg, #2D1624, #49313F)',
              color: '#fff',
              fontFamily: 'inherit',
              fontSize: '14px',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            إعادة تحميل التطبيق
          </button>
        </section>
      </main>
    );
  }
}
