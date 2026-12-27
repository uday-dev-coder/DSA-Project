import { useEffect, useState } from 'react';
import { MessageSquarePlus, Star, Users, X } from 'lucide-react';
import { api } from '../../services/api.js';
import { formatTimeAgo } from '../../utils/mapConfig.js';

const RATING_LABELS = {
  1: 'Needs Improvement',
  2: 'Fair',
  3: 'Good',
  4: 'Very Good',
  5: 'Excellent Experience!'
};

const EXPERIENCE_TAGS = [
  'General',
  'Routing Accuracy',
  'Indoor Maps',
  'Campus AI',
  'Step Tracker',
  'UI & Mobile'
];

export default function ReviewModal({ isOpen, onClose, campusUser, onStatsUpdated }) {
  const [rating, setRating] = useState(5);
  const [hoverRating, setHoverRating] = useState(0);
  const [experienceTag, setExperienceTag] = useState('General');
  const [visitorName, setVisitorName] = useState('');
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [reviewData, setReviewData] = useState({
    totalReviews: 0,
    averageRating: 0,
    breakdown: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
    reviews: []
  });

  useEffect(() => {
    let active = true;
    const loadReviews = async () => {
      try {
        const res = await api.getReviews();
        if (!active) return;
        setReviewData(res);
        onStatsUpdated?.({ totalReviews: res.totalReviews, averageRating: res.averageRating });
      } catch {
        // Ignore transient load error
      }
    };

    if (isOpen) {
      setError('');
      setSuccessMsg('');
      loadReviews();
    }
    return () => {
      active = false;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const activeStar = hoverRating || rating;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (rating < 1 || rating > 5) {
      setError('Please pick between 1 and 5 stars.');
      return;
    }
    setSubmitting(true);
    setError('');
    setSuccessMsg('');
    try {
      const res = await api.submitReview({
        rating,
        comment,
        experienceTag,
        visitorName: campusUser ? undefined : visitorName
      });
      setReviewData({
        totalReviews: res.totalReviews,
        averageRating: res.averageRating,
        breakdown: res.breakdown,
        reviews: [res.review, ...(reviewData.reviews || [])]
      });
      onStatsUpdated?.({ totalReviews: res.totalReviews, averageRating: res.averageRating });
      setComment('');
      setSuccessMsg('Thank you! Your experience rating has been saved.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="pm-modal-backdrop" onClick={onClose}>
      <div className="pm-modal pm-review-modal" onClick={(e) => e.stopPropagation()}>
        <div className="pm-modal-header">
          <span className="pm-modal-title">
            <Star size={18} fill="#f59e0b" color="#f59e0b" /> How Was Your Experience?
          </span>
          <button type="button" className="pm-icon-ghost" onClick={onClose} aria-label="Close reviews">
            <X size={18} />
          </button>
        </div>

        <div className="pm-modal-body">
          {/* Summary Stats Box */}
          <div className="pm-review-summary-card">
            <div className="pm-review-score-col">
              <div className="pm-review-big-score">
                {reviewData.totalReviews > 0 ? reviewData.averageRating.toFixed(1) : '—'}
              </div>
              <div className="pm-review-static-stars">
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star
                    key={`avg-${n}`}
                    size={15}
                    fill={n <= Math.round(reviewData.averageRating || 0) ? '#f59e0b' : 'none'}
                    color={n <= Math.round(reviewData.averageRating || 0) ? '#f59e0b' : '#cbd5e1'}
                  />
                ))}
              </div>
              <div className="pm-review-count-lbl">
                {reviewData.totalReviews} {reviewData.totalReviews === 1 ? 'review' : 'reviews'}
              </div>
            </div>

            <div className="pm-review-bars-col">
              {[5, 4, 3, 2, 1].map((star) => {
                const count = reviewData.breakdown?.[star] || 0;
                const pct =
                  reviewData.totalReviews > 0 ? Math.round((count / reviewData.totalReviews) * 100) : 0;
                return (
                  <div key={`bar-${star}`} className="pm-review-bar-row">
                    <span>{star}★</span>
                    <div className="pm-review-bar-track">
                      <div className="pm-review-bar-fill" style={{ width: `${pct}%` }} />
                    </div>
                    <small>{count}</small>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Interactive Star Rating Form */}
          <form className="pm-review-form" onSubmit={handleSubmit}>
            <div className="pm-review-who">
              <Users size={13} /> Reviewing as:{' '}
              <strong>
                {campusUser
                  ? `${campusUser.displayName} (${campusUser.role === 'faculty' ? 'Faculty' : 'Student'} • ${campusUser.idNumber})`
                  : 'Campus Visitor (No login required)'}
              </strong>
            </div>

            <div className="pm-star-picker-wrap">
              <div className="pm-star-picker" role="radiogroup" aria-label="Rate your experience">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={`pick-${star}`}
                    type="button"
                    className={`pm-star-btn ${star <= activeStar ? 'lit' : ''}`}
                    onMouseEnter={() => setHoverRating(star)}
                    onMouseLeave={() => setHoverRating(0)}
                    onClick={() => setRating(star)}
                    aria-label={`${star} star${star > 1 ? 's' : ''}`}
                  >
                    <Star
                      size={30}
                      fill={star <= activeStar ? '#f59e0b' : 'none'}
                      color={star <= activeStar ? '#f59e0b' : '#94a3b8'}
                    />
                  </button>
                ))}
              </div>
              <div className="pm-star-caption">{RATING_LABELS[activeStar]}</div>
            </div>

            <div className="pm-review-tags">
              {EXPERIENCE_TAGS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className={`pm-review-tag-chip ${experienceTag === tag ? 'active' : ''}`}
                  onClick={() => setExperienceTag(tag)}
                >
                  {tag}
                </button>
              ))}
            </div>

            {!campusUser && (
              <div className="pm-form-row">
                <label>Your Name (Optional for Visitors)</label>
                <input
                  type="text"
                  placeholder="e.g. Parent / Guest / Alumni (leave blank for Campus Visitor)"
                  value={visitorName}
                  onChange={(e) => setVisitorName(e.target.value)}
                />
              </div>
            )}

            <div className="pm-form-row">
              <label>Share Your Feedback (Optional)</label>
              <textarea
                rows={3}
                maxLength={500}
                placeholder="How was your experience finding buildings, classrooms, faculty cabins, or using the AI assistant?"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
            </div>

            {error && <div className="pm-error-box">{error}</div>}
            {successMsg && <div className="pm-success-box">{successMsg}</div>}

            <button type="submit" className="pm-btn-primary full" disabled={submitting}>
              <MessageSquarePlus size={15} />
              {submitting ? 'Submitting Review...' : `Submit ${rating}-Star Review`}
            </button>
          </form>

          {/* Recent User Reviews List */}
          <div className="pm-review-feed">
            <div className="pm-section-head">
              <span>Community Experience Reviews</span>
              <small>{reviewData.totalReviews} total</small>
            </div>
            {(reviewData.reviews || []).length === 0 ? (
              <p className="pm-empty-small">No reviews yet — be the first to rate your Presidency Maps experience!</p>
            ) : (
              <div className="pm-review-list">
                {reviewData.reviews.map((rev) => (
                  <div key={rev.reviewId} className="pm-review-item">
                    <div className="pm-review-item-head">
                      <div>
                        <strong>{rev.authorName || 'Campus Visitor'}</strong>
                        <span className={`pm-rev-role-badge ${rev.userRole}`}>
                          {rev.userRole}
                        </span>
                        {rev.experienceTag && (
                          <span className="pm-rev-tag-pill">{rev.experienceTag}</span>
                        )}
                      </div>
                      <small>{formatTimeAgo(rev.createdAt)}</small>
                    </div>
                    <div className="pm-review-item-stars">
                      {[1, 2, 3, 4, 5].map((s) => (
                        <Star
                          key={`${rev.reviewId}-s-${s}`}
                          size={13}
                          fill={s <= rev.rating ? '#f59e0b' : 'none'}
                          color={s <= rev.rating ? '#f59e0b' : '#cbd5e1'}
                        />
                      ))}
                      <span>{rev.rating}/5</span>
                    </div>
                    {rev.comment && <p className="pm-review-comment">{rev.comment}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
