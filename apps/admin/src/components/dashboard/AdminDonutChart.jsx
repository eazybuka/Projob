import React, { useState, useMemo } from "react";
import { PieChart, CheckCircle2 } from "lucide-react";

export default function AdminDonutChart({ data = [], totalOrders = 0, loading = false }) {
    const [hoveredSegment, setHoveredSegment] = useState(null);

    // SVG parameters
    const size = 180;
    const strokeWidth = 22;
    const radius = (size - strokeWidth) / 2;
    const circumference = 2 * Math.PI * radius;

    // Filter out items with value 0 unless all are 0
    const nonZeroItems = useMemo(() => {
        const filtered = data.filter((d) => d.value > 0);
        return filtered.length > 0 ? filtered : [];
    }, [data]);

    const totalValue = useMemo(() => {
        return data.reduce((acc, curr) => acc + curr.value, 0);
    }, [data]);

    // Calculate stroke offsets for each segment
    const segments = useMemo(() => {
        if (!totalValue) return [];

        let currentOffset = 0;
        return nonZeroItems.map((item) => {
            const fraction = item.value / totalValue;
            const strokeDasharray = `${fraction * circumference} ${circumference}`;
            const strokeDashoffset = -currentOffset;
            currentOffset += fraction * circumference;

            return {
                ...item,
                strokeDasharray,
                strokeDashoffset,
                fraction,
            };
        });
    }, [nonZeroItems, totalValue, circumference]);

    const activeDisplay = hoveredSegment || {
        label: "Total Orders",
        value: totalOrders || totalValue,
        percentage: 100,
        color: "#000B46",
    };

    return (
        <div className="bg-white rounded-2xl p-5 border border-gray-200/90 shadow-sm flex flex-col justify-between">
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                <div className="flex items-center gap-2">
                    <span className="p-1.5 rounded-lg bg-emerald-50 text-emerald-600">
                        <PieChart className="w-4 h-4" />
                    </span>
                    <h3 className="text-sm font-bold text-gray-900 tracking-tight">
                        Order Lifecycle Breakdown
                    </h3>
                </div>
                <span className="text-[11px] font-semibold text-gray-400">Status Ratio</span>
            </div>

            {/* Donut Container */}
            <div className="my-5 flex flex-col sm:flex-row items-center justify-center gap-6">
                <div className="relative w-[180px] h-[180px] flex items-center justify-center">
                    {loading ? (
                        <div className="w-full h-full rounded-full border-4 border-gray-100 border-t-primary_b animate-spin" />
                    ) : totalValue === 0 ? (
                        <div className="w-full h-full rounded-full border-4 border-dashed border-gray-200 flex flex-col items-center justify-center text-center p-3">
                            <span className="text-[11px] font-medium text-gray-400">No orders logged</span>
                        </div>
                    ) : (
                        <svg
                            width={size}
                            height={size}
                            viewBox={`0 0 ${size} ${size}`}
                            className="transform -rotate-90 overflow-visible"
                            onMouseLeave={() => setHoveredSegment(null)}
                        >
                            {/* Background Track */}
                            <circle
                                cx={size / 2}
                                cy={size / 2}
                                r={radius}
                                fill="transparent"
                                stroke="#F1F5F9"
                                strokeWidth={strokeWidth}
                            />

                            {/* Dynamic Segments */}
                            {segments.map((seg, idx) => {
                                const isHovered = hoveredSegment?.id === seg.id;
                                return (
                                    <circle
                                        key={idx}
                                        cx={size / 2}
                                        cy={size / 2}
                                        r={radius}
                                        fill="transparent"
                                        stroke={seg.color}
                                        strokeWidth={isHovered ? strokeWidth + 4 : strokeWidth}
                                        strokeDasharray={seg.strokeDasharray}
                                        strokeDashoffset={seg.strokeDashoffset}
                                        strokeLinecap="round"
                                        className="cursor-pointer transition-all duration-200 hover:opacity-90"
                                        onMouseEnter={() => setHoveredSegment(seg)}
                                    />
                                );
                            })}
                        </svg>
                    )}

                    {/* Center Metric Display */}
                    {totalValue > 0 && (
                        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-4">
                            <span className="text-xl font-black text-gray-950 tracking-tight leading-none">
                                {Number(activeDisplay.value).toLocaleString()}
                            </span>
                            <span className="text-[10px] uppercase font-bold text-gray-400 tracking-wider mt-1 truncate max-w-[120px]">
                                {activeDisplay.label}
                            </span>
                            {hoveredSegment && (
                                <span
                                    className="text-[10px] font-bold mt-0.5 px-1.5 py-0.2 rounded-full"
                                    style={{ color: activeDisplay.color }}
                                >
                                    {activeDisplay.percentage}%
                                </span>
                            )}
                        </div>
                    )}
                </div>

                {/* Legend List */}
                <div className="flex-1 w-full space-y-2">
                    {data.map((item) => (
                        <div
                            key={item.id}
                            onMouseEnter={() => setHoveredSegment(item)}
                            onMouseLeave={() => setHoveredSegment(null)}
                            className={`flex items-center justify-between p-2 rounded-xl text-xs transition-all cursor-pointer ${
                                hoveredSegment?.id === item.id ? "bg-gray-50 font-semibold" : "hover:bg-gray-50/60"
                            }`}
                        >
                            <div className="flex items-center gap-2">
                                <span
                                    className="w-2.5 h-2.5 rounded-full shrink-0"
                                    style={{ backgroundColor: item.color }}
                                />
                                <span className="text-gray-700 font-medium">{item.label}</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <span className="font-bold text-gray-900">{item.value}</span>
                                <span className="text-[11px] text-gray-400 font-medium w-8 text-right">
                                    {item.percentage}%
                                </span>
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            {/* Bottom Insight Footer */}
            <div className="pt-3 border-t border-gray-100 flex items-center justify-between text-[11px] text-gray-500">
                <span className="flex items-center gap-1.5 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                    Fulfillment Integrity
                </span>
                <span className="font-bold text-gray-800">
                    {totalValue > 0
                        ? `${Math.round(((data.find((d) => d.id === "completed")?.value || 0) / totalValue) * 100)}% Fulfilled`
                        : "Ready for orders"}
                </span>
            </div>
        </div>
    );
}
