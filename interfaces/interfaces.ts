import  {type ReactNode} from "react";
import * as React from "react";

export interface HeaderProps {
    leftSide ?: ReactNode | ReactNode[] |string | null;
    rightSide?: ReactNode | ReactNode[] |string | null;
    leftStyle ?: string ;
    rightStyle  ?: string ;
    EnableProfile ?: boolean;
}

export interface InputProps extends React.ComponentProps<"input"> {
    leftIcon?: React.ReactNode;
    rightIcon?: React.ReactNode;
    icon?: React.ReactNode;
}
