type Props = {
  width?: number;
  height?: number;
  className?: string;
};

export const TrustedRouterIcon = ({ width = 64, height = 64, className }: Props) => (
  <div
    aria-label="TrustedRouter"
    className={`flex items-center justify-center rounded-md ${className || ''}`}
    style={{
      backgroundColor: '#0a0e0b',
      height: `${height}px`,
      width: `${width}px`,
    }}
  >
    <svg
      viewBox="0 0 24 24"
      width={width * 0.8}
      height={height * 0.8}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      xmlns="http://www.w3.org/2000/svg"
    >
      <title>TrustedRouter</title>
      <path d="M1.4 7.5H6.5L11 12M1.4 16.5H4L8.5 12M1.4 12H15.5" stroke="#ede8db" strokeWidth="2" />
      <circle cx="15.5" cy="12" r="1.9" fill="#a9cdb9" />
      <path d="M17.4 12H22.6" stroke="#a9cdb9" strokeWidth="2" />
    </svg>
  </div>
);
