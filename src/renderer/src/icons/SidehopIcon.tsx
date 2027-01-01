type Props = {
  width?: number;
  height?: number;
  className?: string;
};

export const SidehopIcon = ({ width = 64, height = 64, className }: Props) => (
  <div
    aria-label="Sidehop"
    className={`flex items-center justify-center rounded-md ${className || ''}`}
    style={{
      backgroundColor: '#111111',
      height: `${height}px`,
      width: `${width}px`,
    }}
  >
    <svg viewBox="7 7 18 18" width={width * 0.6} height={height * 0.6} xmlns="http://www.w3.org/2000/svg">
      <title>Sidehop</title>
      <path d="M12.4 7h10.8v3.6h-10.8zM8.8 10.6h3.6v3.6h-3.6zM12.4 14.2h7.2v3.6h-7.2zM19.6 17.8h3.6v3.6h-3.6zM8.8 21.4h10.8v3.6h-10.8z" fill="#FFFFFF" />
    </svg>
  </div>
);
