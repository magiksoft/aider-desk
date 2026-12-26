type Props = {
  width?: number;
  height?: number;
  className?: string;
};

export const InferIcon = ({ width = 64, height = 64, className }: Props) => (
  <div
    aria-label="Infer"
    className={`flex items-center justify-center rounded-md ${className || ''}`}
    style={{
      backgroundColor: '#0D1410',
      height: `${height}px`,
      width: `${width}px`,
    }}
  >
    <svg viewBox="293 260 702 702" width={width * 0.55} height={height * 0.55} xmlns="http://www.w3.org/2000/svg">
      <title>Infer</title>
      <path d="M393 704 455 538H531L548 446C568 346 656 270 755 270H889L840 424H781C746 424 722 444 715 477L707 538H895Z" fill="#F4F4EF" />
      <path d="m496 714 199-75-77 313H436Z" fill="#F4F4EF" />
    </svg>
  </div>
);
