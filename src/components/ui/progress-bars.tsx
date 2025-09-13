"use client"

import * as React from "react"
import { Progress } from "@/components/ui/progress"

interface ProgressProps {
    progressValues: number[];
}

export function ProgressBar({ progressValues }: ProgressProps) {
    const [progress, setProgress] = React.useState(Array(progressValues.length).fill(0))

    React.useEffect(() => {
        const timer = setTimeout(() => setProgress(progressValues), 500)
        return () => clearTimeout(timer)
    }, [progressValues])

    return (
        <div className="flex gap-4">
            {progressValues.map((_value, index) => (
                <Progress
                    key={index}
                    value={progress[index]}
                    className="w-[60%]"
                />
            ))}
        </div>
    )
}