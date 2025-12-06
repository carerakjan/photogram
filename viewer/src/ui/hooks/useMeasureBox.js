import { useEffect, useState } from "react";
import { viewerEvents } from "../../viewer/viewerCore";

export function useMeasureBox() {
    const [dims, setDims] = useState(null);

    useEffect(() => {
        viewerEvents.on("measureBox:update", setDims);
        return () => viewerEvents.off("measureBox:update", setDims);;
    }, []);

    return dims; // null або {x,y,z} у мм
}
