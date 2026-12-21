export function timing(stage: string, start: number, count?: number) {
  if (process.env.CITE_METRICS === '1') {
    console.error(JSON.stringify({ stage, ms: +(performance.now() - start).toFixed(3), count }));
  }
}
