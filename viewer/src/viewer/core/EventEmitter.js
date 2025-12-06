// ======================================================================
// Simple EventEmitter class (без залежностей, мінімальний, стабільний)
// ======================================================================

export class EventEmitter {
    constructor() {
        this.events = {};
    }

    on(event, handler) {
        if (!this.events[event]) this.events[event] = [];
        this.events[event].push(handler);
    }

    off(event, handler) {
        if (!this.events[event]) return;
        this.events[event] = this.events[event].filter(h => h !== handler);
    }

    emit(event, data) {
        if (!this.events[event]) return;
        for (const handler of this.events[event]) handler(data);
    }

    clear(event) {
        if (event) {
            delete this.events[event];
        } else {
            this.events = {};
        }
    }
}
