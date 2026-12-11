import React, { useCallback, useEffect, useState } from 'react';
import {
  ContributionsApiError,
  fetchModerationQueue,
  submitModerationDecision,
} from '../api/contributionsApi';
import type { AuthUser, ModerationQueuePayload } from '../types/contributions';

interface ModerationViewProps {
  user: AuthUser | null;
  authLoading?: boolean;
  onClose: () => void;
  onNotify: (message: string) => void;
}

type QueueTab = 'reviews' | 'reports' | 'photos' | 'faculty';

export const ModerationView: React.FC<ModerationViewProps> = ({
  user,
  authLoading = false,
  onClose,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<QueueTab>('reviews');
  const [queue, setQueue] = useState<ModerationQueuePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const loadQueue = useCallback(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetchModerationQueue(controller.signal)
      .then((data) => {
        setQueue(data);
        setLoading(false);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(
          err instanceof ContributionsApiError
            ? err.message
            : 'Could not load moderation queue.',
        );
        setLoading(false);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (authLoading) {
      setLoading(true);
      return;
    }
    if (!user?.isModerator) {
      setLoading(false);
      return;
    }
    return loadQueue();
  }, [authLoading, user?.id, user?.isModerator, loadQueue]);

  const handleDecision = async (
    targetType: 'review' | 'report' | 'photo' | 'faculty',
    targetId: string,
    decision: 'approve' | 'reject' | 'dismiss' | 'remove_review',
  ) => {
    setBusyId(targetId);
    try {
      await submitModerationDecision({
        targetType,
        targetId,
        decision,
        note: notes[targetId]?.trim() || undefined,
      });
      onNotify('Moderation decision saved.');
      loadQueue();
    } catch (err) {
      onNotify(
        err instanceof ContributionsApiError
          ? err.message
          : 'Could not apply moderation decision.',
      );
    } finally {
      setBusyId(null);
    }
  };

  if (authLoading) {
    return (
      <section className="liquid-frost liquid-frost-search p-8 text-center flex flex-col items-center gap-3">
        <p className="font-body text-body-md text-light-on-surface-variant">
          Checking your session…
        </p>
      </section>
    );
  }

  if (!user?.isModerator) {
    return (
      <section className="liquid-frost liquid-frost-search p-8 text-center flex flex-col items-center gap-3">
        <h2 className="font-headline text-headline-sm text-light-on-surface">
          Moderator access required
        </h2>
        <p className="font-body text-body-md text-light-on-surface-variant max-w-md">
          Sign in with a moderator account to review pending submissions and reports.
        </p>
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 rounded-[12px] bg-light-primary text-light-on-primary font-label text-label-md"
        >
          Back to Discover
        </button>
      </section>
    );
  }

  const tabs: { id: QueueTab; label: string; count: number }[] = [
    { id: 'reviews', label: 'Reviews', count: queue?.reviews.length ?? 0 },
    { id: 'reports', label: 'Reports', count: queue?.reports.length ?? 0 },
    { id: 'photos', label: 'Campus Photos', count: queue?.photos.length ?? 0 },
    { id: 'faculty', label: 'Faculty', count: queue?.faculty.length ?? 0 },
  ];

  return (
    <section aria-label="Moderation queue" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-headline text-headline-lg-mobile md:text-headline-lg text-light-on-surface">
            Moderation Queue
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant">
            Review pending community submissions, private campus photos, faculty updates, and reports.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadQueue}
            className="px-3.5 py-2 min-h-[40px] rounded-[12px] bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low"
          >
            Refresh
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 min-h-[40px] rounded-[12px] bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-95"
          >
            Done
          </button>
        </div>
      </div>

      {/* Segmented Queue Tabs */}
      <div
        role="tablist"
        aria-label="Moderation categories"
        className="flex items-center gap-1 p-1 rounded-[14px] bg-light-surface-container-low border border-light-outline-variant/60 overflow-x-auto"
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-3.5 py-2 rounded-[10px] font-label text-label-sm whitespace-nowrap tabular-nums transition-colors ${
              activeTab === tab.id
                ? 'bg-light-surface-container-lowest text-light-primary shadow-sm'
                : 'text-light-on-surface-variant hover:text-light-on-surface'
            }`}
          >
            {tab.label} ({tab.count})
          </button>
        ))}
      </div>

      {loading && !queue ? (
        <div className="py-10 text-center font-body text-body-md text-light-on-surface-variant">
          Loading moderation queue…
        </div>
      ) : error ? (
        <div role="alert" className="p-5 rounded-[16px] bg-light-error-container text-light-on-error-container">
          {error}
        </div>
      ) : !queue ? null : (
        <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-[20px] divide-y divide-light-outline-variant/60">
          {/* Pending Reviews */}
          {activeTab === 'reviews' &&
            (queue.reviews.length === 0 ? (
              <p className="p-8 text-center font-body text-body-md text-light-on-surface-variant">
                No pending reviews in the queue.
              </p>
            ) : (
              queue.reviews.map((rev) => (
                <div key={rev.id} className="p-5 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-label-sm text-light-on-surface-variant tabular-nums">
                    <span>
                      <strong className="font-label text-light-on-surface">{rev.authorName}</strong> · School: {rev.schoolId} · {rev.rating}/5 stars
                    </span>
                    <span>{new Date(rev.createdAt).toLocaleString()}</span>
                  </div>
                  <p className="font-body text-body-md text-light-on-surface leading-relaxed">
                    {rev.body}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      placeholder="Optional moderation note…"
                      value={notes[rev.id] ?? ''}
                      onChange={(e) =>
                        setNotes((prev) => ({ ...prev, [rev.id]: e.target.value }))
                      }
                      className="flex-1 min-w-[200px] px-3 py-2 rounded-[10px] bg-light-surface-container-low border border-light-outline-variant font-body text-label-sm"
                    />
                    <button
                      type="button"
                      disabled={busyId === rev.id}
                      onClick={() => handleDecision('review', rev.id, 'approve')}
                      className="px-3.5 py-2 rounded-[10px] bg-emerald-700 text-white font-label text-label-sm hover:opacity-90 disabled:opacity-50"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={busyId === rev.id}
                      onClick={() => handleDecision('review', rev.id, 'reject')}
                      className="px-3.5 py-2 rounded-[10px] bg-light-error text-white font-label text-label-sm hover:opacity-90 disabled:opacity-50"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))
            ))}

          {/* Open Review Reports */}
          {activeTab === 'reports' &&
            (queue.reports.length === 0 ? (
              <p className="p-8 text-center font-body text-body-md text-light-on-surface-variant">
                No open review reports.
              </p>
            ) : (
              queue.reports.map((rep) => (
                <div key={rep.id} className="p-5 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-label-sm text-light-on-surface-variant">
                    <span>
                      Reason: <strong className="font-label text-light-error">{rep.reason}</strong> · School: {rep.schoolId}
                    </span>
                    <span className="tabular-nums">{new Date(rep.createdAt).toLocaleString()}</span>
                  </div>
                  {rep.details && (
                    <p className="font-body text-label-sm text-light-on-surface-variant">
                      Reporter details: {rep.details}
                    </p>
                  )}
                  {rep.review && (
                    <div className="p-3 rounded-[12px] bg-light-surface-container-low border border-light-outline-variant/60">
                      <p className="font-label text-label-sm text-light-on-surface">
                        Reported review by {rep.review.authorName} ({rep.review.rating}/5)
                      </p>
                      <p className="font-body text-body-md text-light-on-surface mt-1">
                        {rep.review.body}
                      </p>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      placeholder="Optional resolution note…"
                      value={notes[rep.id] ?? ''}
                      onChange={(e) =>
                        setNotes((prev) => ({ ...prev, [rep.id]: e.target.value }))
                      }
                      className="flex-1 min-w-[200px] px-3 py-2 rounded-[10px] bg-light-surface-container-low border border-light-outline-variant font-body text-label-sm"
                    />
                    <button
                      type="button"
                      disabled={busyId === rep.id}
                      onClick={() => handleDecision('report', rep.id, 'remove_review')}
                      className="px-3.5 py-2 rounded-[10px] bg-light-error text-white font-label text-label-sm hover:opacity-90 disabled:opacity-50"
                    >
                      Remove review
                    </button>
                    <button
                      type="button"
                      disabled={busyId === rep.id}
                      onClick={() => handleDecision('report', rep.id, 'dismiss')}
                      className="px-3.5 py-2 rounded-[10px] border border-light-outline-variant font-label text-label-sm text-light-on-surface hover:bg-light-surface-container-low disabled:opacity-50"
                    >
                      Dismiss report
                    </button>
                  </div>
                </div>
              ))
            ))}

          {/* Pending Campus Photos */}
          {activeTab === 'photos' &&
            (queue.photos.length === 0 ? (
              <p className="p-8 text-center font-body text-body-md text-light-on-surface-variant">
                No pending campus photos.
              </p>
            ) : (
              queue.photos.map((photo) => (
                <div key={photo.id} className="p-5 flex flex-col sm:flex-row gap-4">
                  <div className="relative w-full sm:w-56 aspect-[16/9] rounded-[12px] overflow-hidden bg-light-surface-container shrink-0">
                    {photo.url ? (
                      <img
                        src={photo.url}
                        alt={photo.caption || 'Pending campus photo'}
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center font-label text-label-sm text-light-on-surface-variant">
                        Signed preview unavailable
                      </div>
                    )}
                  </div>
                  <div className="flex-1 flex flex-col gap-2.5">
                    <div className="text-label-sm text-light-on-surface-variant tabular-nums">
                      <strong className="font-label text-light-on-surface">{photo.authorName}</strong> · School: {photo.schoolId} · {(photo.fileSizeBytes / 1024).toFixed(0)} KB · Metadata stripped
                    </div>
                    <p className="font-body text-body-md text-light-on-surface">
                      {photo.caption || 'No caption provided'}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 mt-auto">
                      <input
                        type="text"
                        placeholder="Optional moderation note…"
                        value={notes[photo.id] ?? ''}
                        onChange={(e) =>
                          setNotes((prev) => ({ ...prev, [photo.id]: e.target.value }))
                        }
                        className="flex-1 min-w-[180px] px-3 py-2 rounded-[10px] bg-light-surface-container-low border border-light-outline-variant font-body text-label-sm"
                      />
                      <button
                        type="button"
                        disabled={busyId === photo.id}
                        onClick={() => handleDecision('photo', photo.id, 'approve')}
                        className="px-3.5 py-2 rounded-[10px] bg-emerald-700 text-white font-label text-label-sm hover:opacity-90 disabled:opacity-50"
                      >
                        Approve & publish
                      </button>
                      <button
                        type="button"
                        disabled={busyId === photo.id}
                        onClick={() => handleDecision('photo', photo.id, 'reject')}
                        className="px-3.5 py-2 rounded-[10px] bg-light-error text-white font-label text-label-sm hover:opacity-90 disabled:opacity-50"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                </div>
              ))
            ))}

          {/* Pending Faculty Updates */}
          {activeTab === 'faculty' &&
            (queue.faculty.length === 0 ? (
              <p className="p-8 text-center font-body text-body-md text-light-on-surface-variant">
                No pending faculty submissions.
              </p>
            ) : (
              queue.faculty.map((entry) => (
                <div key={entry.id} className="p-5 flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-label-sm text-light-on-surface-variant">
                    <span>
                      <strong className="font-label text-light-on-surface">{entry.fullName}</strong> · {entry.roleTitle} · {entry.department}
                    </span>
                    <span>School: {entry.schoolId}</span>
                  </div>
                  <p className="font-body text-body-md text-light-on-surface">
                    {entry.qualifications.length > 0
                      ? entry.qualifications.join(' · ')
                      : 'Qualifications not published'}
                    {entry.subjects.length > 0 ? ` — Subjects: ${entry.subjects.join(', ')}` : ''}
                  </p>
                  <div className="text-label-sm text-light-on-surface-variant tabular-nums">
                    <a
                      href={entry.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-light-primary underline underline-offset-2"
                    >
                      {entry.sourceUrl}
                    </a>{' '}
                    · Last checked {entry.lastCheckedAt}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      placeholder="Optional moderation note…"
                      value={notes[entry.id] ?? ''}
                      onChange={(e) =>
                        setNotes((prev) => ({ ...prev, [entry.id]: e.target.value }))
                      }
                      className="flex-1 min-w-[200px] px-3 py-2 rounded-[10px] bg-light-surface-container-low border border-light-outline-variant font-body text-label-sm"
                    />
                    <button
                      type="button"
                      disabled={busyId === entry.id}
                      onClick={() => handleDecision('faculty', entry.id, 'approve')}
                      className="px-3.5 py-2 rounded-[10px] bg-emerald-700 text-white font-label text-label-sm hover:opacity-90 disabled:opacity-50"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={busyId === entry.id}
                      onClick={() => handleDecision('faculty', entry.id, 'reject')}
                      className="px-3.5 py-2 rounded-[10px] bg-light-error text-white font-label text-label-sm hover:opacity-90 disabled:opacity-50"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))
            ))}
        </div>
      )}
    </section>
  );
};
