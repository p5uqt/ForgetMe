import { useEffect, useRef } from "react";
import * as echarts from "echarts/core";
import {
  BarChart,
  LineChart,
  SunburstChart,
  TreemapChart,
} from "echarts/charts";
import { GridComponent, TooltipComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
echarts.use([
  BarChart,
  LineChart,
  SunburstChart,
  TreemapChart,
  GridComponent,
  TooltipComponent,
  CanvasRenderer,
]);
export default function Chart({
  option,
  height = 195,
  select,
}: {
  option: echarts.EChartsCoreOption;
  height?: number | string;
  select?: (index: number, context: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const div = ref.current!,
      chart = echarts.init(div);
    chart.setOption({
      animationDuration: 300,
      textStyle: { fontFamily: "Inter Variable", color: "#98a1b1" },
      ...option,
    });
    chart.on("click", (e) =>
      select?.(
        (e.data as { entryIndex?: number })?.entryIndex ?? e.dataIndex,
        false,
      ),
    );
    chart.on("contextmenu", (e) =>
      select?.(
        (e.data as { entryIndex?: number })?.entryIndex ?? e.dataIndex,
        true,
      ),
    );
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(div);
    return () => {
      observer.disconnect();
      chart.dispose();
    };
  }, [option, select]);
  return (
    <div
      ref={ref}
      style={{ height, width: "100%" }}
      onContextMenu={(e) => e.preventDefault()}
    />
  );
}
