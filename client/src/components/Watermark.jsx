// Small "Created by" badge in the bottom-right corner.
export default function Watermark({ raised = false }) {
  return (
    <div className={`watermark ${raised ? 'raised' : ''}`} aria-label="Created by Polaris student">
      <span className="wm-spark">✦</span> Created by <strong>Polaris student</strong>
    </div>
  );
}
