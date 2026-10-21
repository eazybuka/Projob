import React, { useState, useMemo } from "react";
import { formatNaira } from "./useDashboardData";
import { TrendingUp, Layers, Calendar } from "lucide-react";

export default function AdminAreaChart({ data = [], loading = false }) {
    const [activeMetric, setActiveMetric] = useState("revenue"); // "revenue" | "orders"
    const [hoveredIndex, setHoveredIndex] = useState(null);

    // Chart dimensions
    const width = 700;
    const height = 240;
    const padding = { top: 25, right: 30, bottom: 40, left: 60 };
    const chartW = width - padding.left - padding.right;
    const chartH = height - padding.top - padding.bottom;

    // Extract values based on activeMetric
    const values = useMemo(() => {
        return data.map((d) => (activeMetric === "revenue" ? d.revenue || 0 : d.orders || 0));
    }, [data, activeMetric]);

    const maxValue = useMemo(() => {
        const max = Math.max(...values, 0);
        return max === 0 ? (activeMetric === "revenue" ? 100000 : 10) : max * 1.15; // 15% head room
    }, [values, activeMetric]);

    // Map points to SVG coordinates
    const points = useMemo(() => {
        if (!data.length) return [];
        const step = chartW / Math.max(data.length - 1, 1);
        return values.map((val, i) => {
            const x = padding.left + i * step;
            const y = padding.top + chartH - (val / maxValue) * chartH;
            return { x, y, value: val, raw: data[i] };
        });
    }, [values, data, chartW, chartH, padding.left, padding.top, maxValue]);

    // Generate smooth cubic Bézier curve SVG path
    const pathD = useMemo(() => {
        if (!points.length) return "";
        if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;

        let d = `M ${points[0].x} ${points[0].y}`;
        for (let i = 0; i < points.length - 1; i++) {
            const curr = points[i];
            const next = points[i + 1];
            const cpX1 = curr.x + (next.x - curr.x) / 2.5;
            const cpY1 = curr.y;
            const cpX2 = next.x - (next.x - curr.x) / 2.5;
            const cpY2 = next.y;
            d += ` C ${cpX1} ${cpY1}, ${cpX2} ${cpY2}, ${next.x} ${next.y}`;
        }
        return d;
    }, [points]);

    // Area closed path for gradient fill
    const areaD = useMemo(() => {
        if (!points.length) return "";
        const base = padding.top + chartH;
        return `${pathD} L ${points[points.length - 1].x} ${base} L ${points[0].x} ${base} Z`;
    }, [pathD, points, padding.top, chartH]);

    // Gridline intervals
    const gridY = [0, 0.33, 0.66, 1];

    const hoveredPoint = hoveredIndex !== null && points[hoveredIndex] ? points[hoveredIndex] : null;

    const totalInPeriod = useMemo(() => {
        const sum = values.reduce((a, b) => a + b, 0);
        return activeMetric === "revenue" ? formatNaira(sum) : `${sum} Orders`;
    }, [values, activeMetric]);

    return (
        <div className="bg-white rounded-2xl p-5 border border-gray-200/90 shadow-sm relative flex flex-col justify-between">
            {/* Top Bar with Title, Metric Switch, and Active Total */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-gray-100">
                <div>
                    <div className="flex items-center gap-2">
                        <span className="p-1.5 rounded-lg bg-primary_b text-white">
                            <TrendingUp className="w-4 h-4 text-amber-400" />
                        </span>
                        <h3 className="text-sm font-bold text-gray-900 tracking-tight">
                            Platform Velocity & Revenue
                        </h3>
                    </div>
                    <p className="text-xs text-gray-500 mt-1">
                        6-Month volume trajectory • <span className="font-semibold text-gray-800">{totalInPeriod}</span>
                    </p>
                </div>

                {/* Metric toggle */}
                <div className="flex items-center bg-gray-100/90 p-1 rounded-xl self-start sm:self-auto">
                    <button
                        onClick={() => setActiveMetric("revenue")}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                            activeMetric === "revenue"
                                ? "bg-white text-gray-950 shadow-xs"
                                : "text-gray-500 hover:text-gray-900"
                        }`}
                    >
                        Gross Volume (₦)
                    </button>
                    <button
                        onClick={() => setActiveMetric("orders")}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                            activeMetric === "orders"
                                ? "bg-white text-gray-950 shadow-xs"
                                : "text-gray-500 hover:text-gray-900"
                        }`}
                    >
                        Order Volume
                    </button>
                </div>
            </div>

            {/* SVG Visualizer */}
            <div className="relative w-full mt-4 h-[240px]">
                {loading ? (
                    <div className="absolute inset-0 flex items-center justify-center bg-white/70 backdrop-blur-xs">
                        <div className="flex items-center gap-2 text-xs font-medium text-gray-400">
                            <span className="w-2 h-2 rounded-full bg-primary_b animate-ping" />
                            Rendering volume trajectory...
                        </div>
                    </div>
                ) : points.length === 0 ? (
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-gray-400">
                        <Calendar className="w-8 h-8 text-gray-300 mb-1" />
                        <p className="text-xs font-medium">No order activity recorded in this period</p>
                    </div>
                ) : null}

                <svg
                    viewBox={`0 0 ${width} ${height}`}
                    className="w-full h-full overflow-visible"
                    onMouseLeave={() => setHoveredIndex(null)}
                >
                    <defs>
                        {/* Area Fill Gradient */}
                        <linearGradient id="areaGradient" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={activeMetric === "revenue" ? "#000B46" : "#2563EB"} stopOpacity="0.25" />
                            <stop offset="85%" stopColor={activeMetric === "revenue" ? "#000B46" : "#2563EB"} stopOpacity="0.01" />
                            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
                        </linearGradient>

                        {/* Stroke Gradient */}
                        <linearGradient id="strokeGradient" x1="0" y1="0" x2="1" y2="0">
                            <stop offset="0%" stopColor="#FF9500" />
                            <stop offset="50%" stopColor={activeMetric === "revenue" ? "#000B46" : "#2563EB"} />
                            <stop offset="100%" stopColor="#10B981" />
                        </linearGradient>

                        {/* Glow Filter */}
                        <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
                            <feDropShadow dx="0" dy="2" stdDeviation="3" floodColor="#000B46" floodOpacity="0.2" />
                        </filter>
                    </defs>

                    {/* Horizontal Reference Lines */}
                    {gridY.map((ratio, idx) => {
                        const y = padding.top + chartH * ratio;
                        const val = maxValue * (1 - ratio);
                        const label = activeMetric === "revenue"
                            ? val >= 1000000
                                ? `₦${(val / 1000000).toFixed(1)}M`
                                : val >= 1000
                                ? `₦${(val / 1000).toFixed(0)}k`
                                : `₦${Math.round(val)}`
                            : Math.round(val);

                        return (
                            <g key={idx}>
                                <line
                                    x1={padding.left}
                                    y1={y}
                                    x2={width - padding.right}
                                    y2={y}
                                    stroke="#F1F5F9"
                                    strokeWidth="1"
                                    strokeDasharray="4 4"
                                />
                                <text
                                    x={padding.left - 10}
                                    y={y + 4}
                                    textAnchor="end"
                                    className="text-[10px] fill-gray-400 font-medium"
                                >
                                    {label}
                                </text>
                            </g>
                        );
                    })}

                    {/* Gradient Area Fill */}
                    {areaD && <path d={areaD} fill="url(#areaGradient)" />}

                    {/* Smooth Bézier Stroke Curve */}
                    {pathD && (
                        <path
                            d={pathD}
                            fill="none"
                            stroke="url(#strokeGradient)"
                            strokeWidth="3.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            filter="url(#glow)"
                        />
                    )}

                    {/* X-axis Ticks & Hover Catchers */}
                    {points.map((p, i) => (
                        <g key={i}>
                            {/* Hover Vertical Area Catcher */}
                            <rect
                                x={p.x - (chartW / (points.length * 2))}
                                y={padding.top}
                                width={chartW / points.length}
                                height={chartH}
                                fill="transparent"
                                className="cursor-pointer"
                                onMouseEnter={() => setHoveredIndex(i)}
                            />

                            {/* Label */}
                            <text
                                x={p.x}
                                y={height - 12}
                                textAnchor="middle"
                                className={`text-[11px] font-semibold transition-colors ${
                                    hoveredIndex === i ? "fill-gray-900 font-bold" : "fill-gray-400"
                                }`}
                            >
                                {p.raw?.label}
                            </text>

                            {/* Dot on Data Point */}
                            <circle
                                cx={p.x}
                                cy={p.y}
                                r={hoveredIndex === i ? 6 : 4}
                                fill={hoveredIndex === i ? "#FF9500" : "#FFFFFF"}
                                stroke={activeMetric === "revenue" ? "#000B46" : "#2563EB"}
                                strokeWidth="2.5"
                                className="transition-all"
                            />
                        </g>
                    ))}

                    {/* Active Hover Crosshair Line */}
                    {hoveredPoint && (
                        <g pointerEvents="none">
                            <line
                                x1={hoveredPoint.x}
                                y1={padding.top}
                                x2={hoveredPoint.x}
                                y2={padding.top + chartH}
                                stroke="#000B46"
                                strokeWidth="1.5"
                                strokeDasharray="3 3"
                                strokeOpacity="0.6"
                            />
                            <circle
                                cx={hoveredPoint.x}
                                cy={hoveredPoint.y}
                                r="8"
                                fill="#FF9500"
                                fillOpacity="0.25"
                            />
                        </g>
                    )}
                </svg>

                {/* Floating Interactive Tooltip */}
                {hoveredPoint && (
                    <div
                        className="absolute z-20 pointer-events-none transform -translate-x-1/2 -translate-y-full mb-3 bg-slate-900 text-white px-3.5 py-2.5 rounded-xl shadow-xl border border-slate-700/80 text-xs backdrop-blur-md transition-all"
                        style={{
                            left: `${(hoveredPoint.x / width) * 100}%`,
                            top: `${(hoveredPoint.y / height) * 100}%`,
                        }}
                    >
                        <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                            {hoveredPoint.raw?.label}
                        </div>
                        <div className="mt-1 flex items-baseline gap-2">
                            <span className="font-bold text-amber-400 text-sm">
                                {activeMetric === "revenue"
                                    ? formatNaira(hoveredPoint.raw?.revenue)
                                    : `${hoveredPoint.raw?.orders} Orders`}
                            </span>
                        </div>
                        <div className="mt-1 text-[10px] text-slate-300">
                            {activeMetric === "revenue"
                                ? `${hoveredPoint.raw?.orders || 0} Orders fulfilled`
                                : formatNaira(hoveredPoint.raw?.revenue || 0)}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
