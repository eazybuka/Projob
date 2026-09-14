import { PieChart, Pie, ResponsiveContainer, Cell } from 'recharts';

const data = [
    { name: 'Ticket Sold', value: 6, color: '#FFDB58' },
    { name: 'Ticket Left', value: 20, color: '#E5E7EB' },
];

export default function TicketSalesPieChart() {
    const total = data.reduce((sum, entry) => sum + entry.value, 0);

    return (
        <div className="flex flex-col items-center  bg-white rounded-lg">
            <h3 className="text-lg font-semibold text-gray-800 mb-4">Ticket Sales</h3>

            <div className="flex items-center gap-6">
                {/* Pie Chart */}
                <div className="relative w-32 h-32">
                    <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                            <Pie
                                data={data}
                                cx="50%"
                                cy="50%"
                                innerRadius={45}
                                outerRadius={60}
                                paddingAngle={0}
                                dataKey="value"
                                startAngle={90}
                                endAngle={450}
                            >
                                {data.map((entry, index) => (
                                    <Cell key={`cell-${index}`} fill={entry.color} />
                                ))}
                            </Pie>
                        </PieChart>
                    </ResponsiveContainer>

                    {/* Center text */}
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-xl font-bold text-gray-800">
              {data[0].value}/{total}
            </span>
                    </div>
                </div>

                {/* Legend */}
                <div className="flex flex-col gap-3">
                    {data.map((entry, index) => (
                        <div key={index} className="flex items-center gap-2">
                            <div
                                className="w-3 h-3 rounded-sm"
                                style={{ backgroundColor: entry.color }}
                            />
                            <span className="text-sm text-gray-700">{entry.name}</span>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}