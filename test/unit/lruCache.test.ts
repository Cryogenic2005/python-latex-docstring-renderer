import * as assert from 'assert';
import { LruCache } from '../../src/cache/lruCache.js';

suite('LruCache', () => {
	test('stores and retrieves values', () => {
		const cache = new LruCache<string, number>(3);
		cache.set('a', 1);
		cache.set('b', 2);

		assert.strictEqual(cache.get('a'), 1);
		assert.strictEqual(cache.get('b'), 2);
		assert.strictEqual(cache.get('c'), undefined);
		assert.strictEqual(cache.size, 2);
	});

	test('evicts least-recently-used entry when capacity is exceeded', () => {
		const cache = new LruCache<string, number>(2);
		cache.set('a', 1);
		cache.set('b', 2);
		// Access 'a' so 'b' becomes least recently used.
		assert.strictEqual(cache.get('a'), 1);

		cache.set('c', 3);

		assert.strictEqual(cache.size, 2);
		assert.strictEqual(cache.get('a'), 1);
		assert.strictEqual(cache.get('b'), undefined);
		assert.strictEqual(cache.get('c'), 3);
	});

	test('updates existing key in place and promotes recency', () => {
		const cache = new LruCache<string, number>(2);
		cache.set('a', 1);
		cache.set('b', 2);
		cache.set('a', 10);
		cache.set('c', 3);

		assert.strictEqual(cache.get('a'), 10);
		assert.strictEqual(cache.get('b'), undefined);
		assert.strictEqual(cache.get('c'), 3);
	});

	test('clears all entries', () => {
		const cache = new LruCache<string, number>(2);
		cache.set('a', 1);
		cache.set('b', 2);
		cache.clear();

		assert.strictEqual(cache.size, 0);
		assert.strictEqual(cache.get('a'), undefined);
	});

	test('throws RangeError for non-positive capacity', () => {
		assert.throws(() => new LruCache<string, number>(0), RangeError);
		assert.throws(() => new LruCache<string, number>(-5), RangeError);
	});
});
