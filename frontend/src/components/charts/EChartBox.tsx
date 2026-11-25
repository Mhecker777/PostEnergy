import * as React from "react";
import * as echarts from "echarts";

import { cn } from "@/lib/utils";

interface EChartBoxProps {
  option: echarts.EChartsOption;
  className?: string;
}

export function EChartBox({ option, className }: EChartBoxProps) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const chartRef = React.useRef<echarts.ECharts | null>(null);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) {
      return;
    }

    const instance = echarts.init(el);
    chartRef.current = instance;

    const handleResize = () => {
      instance.resize();
    };

    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(handleResize)
        : null;
    observer?.observe(el);
    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
      observer?.disconnect();
      instance.dispose();
      chartRef.current = null;
    };
  }, []);

  React.useEffect(() => {
    chartRef.current?.setOption(option, true);
  }, [option]);

  return <div ref={containerRef} className={cn("h-72 w-full", className)} />;
}
