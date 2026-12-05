export class LruCache<K, V> {
	private readonly maxSize: number;
	private readonly store = new Map<K, V>();

	constructor(maxSize: number) {
		if (!Number.isInteger(maxSize) || maxSize <= 0) {
			throw new RangeError('LruCache maxSize must be a positive integer.');
		}
		this.maxSize = maxSize;
	}

	get size(): number {
		return this.store.size;
	}

	get(key: K): V | undefined {
		if (!this.store.has(key)) {
			return undefined;
		}
		const value = this.store.get(key) as V;
		this.store.delete(key);
		this.store.set(key, value);
		return value;
	}

	set(key: K, value: V): void {
		if (this.store.has(key)) {
			this.store.delete(key);
		}
		this.store.set(key, value);
		if (this.store.size > this.maxSize) {
			const oldestKey = this.store.keys().next().value as K;
			this.store.delete(oldestKey);
		}
	}

	clear(): void {
		this.store.clear();
	}
}
