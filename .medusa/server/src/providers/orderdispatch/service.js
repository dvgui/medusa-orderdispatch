"use strict";
var __classPrivateFieldGet = (this && this.__classPrivateFieldGet) || function (receiver, state, kind, f) {
    if (kind === "a" && !f) throw new TypeError("Private accessor was defined without a getter");
    if (typeof state === "function" ? receiver !== state || !f : !state.has(receiver)) throw new TypeError("Cannot read private member from an object whose class did not declare it");
    return kind === "m" ? f : kind === "a" ? f.call(receiver) : f ? f.value : state.get(receiver);
};
var __classPrivateFieldSet = (this && this.__classPrivateFieldSet) || function (receiver, state, value, kind, f) {
    if (kind === "m") throw new TypeError("Private method is not writable");
    if (kind === "a" && !f) throw new TypeError("Private accessor was defined without a setter");
    if (typeof state === "function" ? receiver !== state || !f : !state.has(receiver)) throw new TypeError("Cannot write private member to an object whose class did not declare it");
    return (kind === "a" ? f.call(receiver, value) : f ? f.value = value : state.set(receiver, value)), value;
};
var _OrderDispatchFulfillmentService_instances, _OrderDispatchFulfillmentService_stockItems, _OrderDispatchFulfillmentService_countries, _OrderDispatchFulfillmentService_rates, _OrderDispatchFulfillmentService_createOrAdopt, _OrderDispatchFulfillmentService_createUnderResendReference, _OrderDispatchFulfillmentService_ratesFor, _OrderDispatchFulfillmentService_countryName, _OrderDispatchFulfillmentService_resolveStockItems;
Object.defineProperty(exports, "__esModule", { value: true });
const utils_1 = require("@medusajs/framework/utils");
const constants_1 = require("../../constants");
const build_order_1 = require("../../lib/build-order");
const adopt_order_1 = require("../../lib/adopt-order");
const orderdispatch_client_1 = require("../../lib/orderdispatch-client");
const country_1 = require("../../lib/country");
const sku_1 = require("../../lib/sku");
const rates_1 = require("../../lib/rates");
const options_1 = require("./options");
/**
 * OrderDispatch (ODM) 3PL. `createFulfillment` pushes the order to ODM when an
 * admin fulfils it; ODM's own shipping rules pick the courier. Dispatch and
 * tracking come back through the `orderdispatch-tracking` job, which marks the
 * order shipped with `createOrderShipmentWorkflow`.
 */
const optionFor = (id) => constants_1.ORDERDISPATCH_FULFILLMENT_OPTIONS.find((option) => option.id === id);
const MAX_RESEND_ATTEMPTS = 9;
const isDuplicateReference = (error) => error instanceof orderdispatch_client_1.OrderDispatchError && /already exists/i.test(error.message);
class OrderDispatchFulfillmentService extends utils_1.AbstractFulfillmentProviderService {
    static validateOptions(options) {
        (0, options_1.resolveOrderDispatchOptions)(options);
    }
    constructor({ logger }, options) {
        super();
        _OrderDispatchFulfillmentService_instances.add(this);
        _OrderDispatchFulfillmentService_stockItems.set(this, new Map());
        _OrderDispatchFulfillmentService_countries.set(this, void 0);
        _OrderDispatchFulfillmentService_rates.set(this, new Map());
        this.logger_ = logger;
        this.options_ = (0, options_1.resolveOrderDispatchOptions)(options);
        this.client_ = new orderdispatch_client_1.OrderDispatchClient(this.options_);
    }
    async getFulfillmentOptions() {
        return constants_1.ORDERDISPATCH_FULFILLMENT_OPTIONS.map(({ id, name }) => ({ id, name }));
    }
    async validateFulfillmentData(optionData, data) {
        return { ...optionData, ...data };
    }
    async validateOption(data) {
        return constants_1.ORDERDISPATCH_FULFILLMENT_OPTIONS.some((option) => option.id === data.id);
    }
    /** The international options are priced live from ODM's DDP rates. */
    async canCalculate(option) {
        return Boolean(optionFor(option.data?.id)?.rate);
    }
    /**
     * ODM's DDP rate for the delivery country and parcel weight, plus the
     * markup. GBP and tax-exclusive, like the store's flat options.
     */
    async calculatePrice(optionData, _data, context) {
        const option = optionFor(optionData.id);
        if (!option?.rate) {
            throw new utils_1.MedusaError(utils_1.MedusaError.Types.INVALID_DATA, `OrderDispatch option ${String(optionData.id)} has a flat price`);
        }
        const country = context.shipping_address?.country_code?.trim().toUpperCase();
        if (!country) {
            throw new utils_1.MedusaError(utils_1.MedusaError.Types.INVALID_DATA, "Enter a delivery address to see the shipping price");
        }
        const kg = (0, rates_1.parcelWeightKg)(context.items, this.options_.packagingGrams);
        const rate = (0, rates_1.pickRate)(await __classPrivateFieldGet(this, _OrderDispatchFulfillmentService_instances, "m", _OrderDispatchFulfillmentService_ratesFor).call(this, country, kg), option.rate);
        if (!rate) {
            throw new utils_1.MedusaError(utils_1.MedusaError.Types.NOT_ALLOWED, `${option.name} doesn't deliver to ${country}`);
        }
        return {
            calculated_amount: (0, rates_1.withMarkup)(rate.Price, this.options_.rateMarkupPercent),
            is_calculated_price_tax_inclusive: false,
        };
    }
    async createFulfillment(data, items, order, fulfillment) {
        const existing = data;
        if (existing.odOrderNumber) {
            // A retried workflow must not create a second ODM order.
            return { data, labels: [] };
        }
        if (!order) {
            throw new utils_1.MedusaError(utils_1.MedusaError.Types.INVALID_DATA, "OrderDispatch needs the order to push it");
        }
        const resendClaimId = fulfillment.metadata?.resend_claim_id;
        try {
            const built = (0, build_order_1.buildOrderDispatchOrder)({
                order: order,
                items: items,
                resendClaimId: typeof resendClaimId === "string" ? resendClaimId : null,
                referencePrefix: this.options_.referencePrefix,
                shippingService: this.options_.shippingService,
            });
            const stockItems = await __classPrivateFieldGet(this, _OrderDispatchFulfillmentService_instances, "m", _OrderDispatchFulfillmentService_resolveStockItems).call(this, built.request.OrderItems.map((line) => line.Sku));
            const request = {
                ...built.request,
                OrderItems: built.request.OrderItems.map((line) => {
                    const stockItem = stockItems.get(line.Sku);
                    // The warehouse picks by ODM's own item name, so the line carries it
                    // (some items are named by warehouse code, e.g. "TR10", not by product).
                    return {
                        ...line,
                        Sku: stockItem.Sku,
                        StockItemId: stockItem.StockItemId,
                        Title: stockItem.Title?.trim() || line.Title,
                    };
                }),
                DeliveryAddress: {
                    ...built.request.DeliveryAddress,
                    Country: await __classPrivateFieldGet(this, _OrderDispatchFulfillmentService_instances, "m", _OrderDispatchFulfillmentService_countryName).call(this, built.request.DeliveryAddress.Country),
                },
            };
            // ODM's rules read the customer's Express choice from the SubSource.
            const subSource = `${built.subSource}${optionFor(data.id)?.subSourceSuffix ?? ""}`;
            const created = await __classPrivateFieldGet(this, _OrderDispatchFulfillmentService_instances, "m", _OrderDispatchFulfillmentService_createOrAdopt).call(this, request, built.reference, subSource);
            this.logger_.info(`[orderdispatch] pushed ${created.reference} (${subSource}) as ODM order ${created.orderNumber}`);
            const pushed = {
                odOrderNumber: created.orderNumber,
                odReference: created.reference,
                odSubSource: subSource,
                odPushedAt: new Date().toISOString(),
                ...(created.adoptedAfter ? { odAdoptedAfter: created.adoptedAfter } : {}),
            };
            return { data: { ...data, ...pushed }, labels: [] };
        }
        catch (error) {
            if (error instanceof build_order_1.OrderBuildError || error instanceof orderdispatch_client_1.OrderDispatchError) {
                this.logger_.error(`[orderdispatch] push failed for order ${order.display_id ?? order.id}: ${error.message}`);
                // INVALID_DATA reaches the admin's fulfil dialog with the reason.
                throw new utils_1.MedusaError(utils_1.MedusaError.Types.INVALID_DATA, `OrderDispatch: ${error.message}`);
            }
            throw error;
        }
    }
    /**
     * ODM has no cancel API. Medusa's cancel still goes ahead; the app's
     * `order.fulfillment_canceled` subscriber alerts someone to cancel the ODM
     * order in its dashboard before it is picked.
     */
    async cancelFulfillment(data) {
        const { odOrderNumber, odReference } = data;
        if (odOrderNumber) {
            this.logger_.warn(`[orderdispatch] fulfillment for ${odReference} cancelled in Medusa — cancel ODM order ${odOrderNumber} in the OrderDispatch dashboard`);
        }
        return { ...data, odCancelRequested: Boolean(odOrderNumber) };
    }
    async createReturnFulfillment() {
        throw new utils_1.MedusaError(utils_1.MedusaError.Types.NOT_ALLOWED, "OrderDispatch returns go through the OrderDispatch returns portal, not Medusa");
    }
}
_OrderDispatchFulfillmentService_stockItems = new WeakMap(), _OrderDispatchFulfillmentService_countries = new WeakMap(), _OrderDispatchFulfillmentService_rates = new WeakMap(), _OrderDispatchFulfillmentService_instances = new WeakSet(), _OrderDispatchFulfillmentService_createOrAdopt = 
/**
 * CreateOrder — or, when ODM answers with an error but saved the order anyway
 * (see findAdoptableOrder), the open order it holds for this push.
 */
async function _OrderDispatchFulfillmentService_createOrAdopt(request, reference, subSource) {
    const { source } = this.options_;
    try {
        return { orderNumber: (await this.client_.createOrder(request, { source, subSource })).OrderNumber, reference };
    }
    catch (error) {
        if (!(error instanceof orderdispatch_client_1.OrderDispatchError))
            throw error;
        let adopted;
        try {
            adopted = (0, adopt_order_1.findAdoptableOrder)(await this.client_.getOpenOrders(), {
                reference,
                source,
                subSource,
                lines: request.OrderItems,
            });
        }
        catch (lookupError) {
            const reason = lookupError instanceof Error ? lookupError.message : String(lookupError);
            this.logger_.warn(`[orderdispatch] could not check ODM's open orders for ${reference}: ${reason}`);
        }
        if (adopted) {
            this.logger_.warn(`[orderdispatch] ODM answered "${error.message}" but holds open order ${adopted.NumOrderId} for ${reference}; adopting it`);
            return { orderNumber: String(adopted.NumOrderId), reference, adoptedAfter: error.message };
        }
        if (!isDuplicateReference(error))
            throw error;
        return __classPrivateFieldGet(this, _OrderDispatchFulfillmentService_instances, "m", _OrderDispatchFulfillmentService_createUnderResendReference).call(this, request, reference, subSource);
    }
}, _OrderDispatchFulfillmentService_createUnderResendReference = 
/**
 * ODM keeps a cancelled order's reference forever and refuses to reuse it,
 * so a fulfillment cancelled and sent again (an order edited after it was
 * pushed) goes out as "<reference>-2", "-3", …
 */
async function _OrderDispatchFulfillmentService_createUnderResendReference(request, reference, subSource) {
    const { source } = this.options_;
    let lastError;
    for (let attempt = 2; attempt <= MAX_RESEND_ATTEMPTS; attempt++) {
        const resendReference = `${reference}-${attempt}`;
        try {
            const created = await this.client_.createOrder({ ...request, ShippingDetails: { ...request.ShippingDetails, ReferenceNumber: resendReference } }, { source, subSource });
            this.logger_.warn(`[orderdispatch] reference ${reference} is taken in ODM; sent as ${resendReference}`);
            return { orderNumber: created.OrderNumber, reference: resendReference };
        }
        catch (error) {
            if (!isDuplicateReference(error))
                throw error;
            lastError = error;
        }
    }
    throw lastError;
}, _OrderDispatchFulfillmentService_ratesFor = 
/** ODM's rates for a country and weight, cached so checkout doesn't hammer ODM. */
async function _OrderDispatchFulfillmentService_ratesFor(country, kg) {
    const key = `${country}:${kg}`;
    const cached = __classPrivateFieldGet(this, _OrderDispatchFulfillmentService_rates, "f").get(key);
    if (cached && Date.now() - cached.fetchedAt <= this.options_.rateCacheMs)
        return cached.rates;
    const rates = await this.client_.getShippingRates(country, kg);
    __classPrivateFieldGet(this, _OrderDispatchFulfillmentService_rates, "f").set(key, { rates, fetchedAt: Date.now() });
    return rates;
}, _OrderDispatchFulfillmentService_countryName = 
/** ODM's country name for an ISO code (its list is cached for a day). */
async function _OrderDispatchFulfillmentService_countryName(iso2) {
    const now = Date.now();
    if (!__classPrivateFieldGet(this, _OrderDispatchFulfillmentService_countries, "f") || now - __classPrivateFieldGet(this, _OrderDispatchFulfillmentService_countries, "f").fetchedAt > 24 * 60 * 60_000) {
        __classPrivateFieldSet(this, _OrderDispatchFulfillmentService_countries, { names: await this.client_.getCountries(), fetchedAt: now }, "f");
    }
    const name = (0, country_1.odmCountryName)(iso2, __classPrivateFieldGet(this, _OrderDispatchFulfillmentService_countries, "f").names);
    if (!name)
        throw new build_order_1.OrderBuildError(`OrderDispatch doesn't list the delivery country ${iso2}`);
    return name;
}, _OrderDispatchFulfillmentService_resolveStockItems = 
/**
 * The ODM stock item (exact SKU + StockItemId) for each Medusa SKU. Every SKU
 * must exist in ODM, plain or with the company prefix, or the order would
 * land there unpickable — so a missing one fails the fulfilment instead.
 */
async function _OrderDispatchFulfillmentService_resolveStockItems(skus) {
    const now = Date.now();
    const resolved = new Map();
    const missing = [];
    for (const sku of new Set(skus)) {
        const cached = __classPrivateFieldGet(this, _OrderDispatchFulfillmentService_stockItems, "f").get(sku);
        if (cached && now - cached.fetchedAt <= this.options_.skuCacheMs) {
            resolved.set(sku, cached.item);
            continue;
        }
        const item = (0, sku_1.matchOdmStockItem)(sku, await this.client_.searchStockItems(sku), this.options_.skuPrefix);
        if (!item) {
            missing.push(sku);
            continue;
        }
        __classPrivateFieldGet(this, _OrderDispatchFulfillmentService_stockItems, "f").set(sku, { item, fetchedAt: now });
        resolved.set(sku, item);
    }
    if (missing.length) {
        throw new build_order_1.OrderBuildError(`${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} not set up in OrderDispatch — add ${missing.length === 1 ? "it" : "them"} to OrderDispatch inventory first`);
    }
    return resolved;
};
OrderDispatchFulfillmentService.identifier = constants_1.ORDERDISPATCH_IDENTIFIER;
exports.default = OrderDispatchFulfillmentService;
//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoic2VydmljZS5qcyIsInNvdXJjZVJvb3QiOiIiLCJzb3VyY2VzIjpbIi4uLy4uLy4uLy4uLy4uL3NyYy9wcm92aWRlcnMvb3JkZXJkaXNwYXRjaC9zZXJ2aWNlLnRzIl0sIm5hbWVzIjpbXSwibWFwcGluZ3MiOiI7Ozs7Ozs7Ozs7Ozs7O0FBQUEscURBQTJGO0FBYTNGLCtDQUl3QjtBQUN4Qix1REFLOEI7QUFDOUIsdURBQTBEO0FBQzFELHlFQUF3RjtBQUN4RiwrQ0FBa0Q7QUFDbEQsdUNBQW9FO0FBQ3BFLDJDQUFzRTtBQUV0RSx1Q0FJa0I7QUFJbEI7Ozs7O0dBS0c7QUFDSCxNQUFNLFNBQVMsR0FBRyxDQUFDLEVBQVcsRUFBRSxFQUFFLENBQUMsNkNBQWlDLENBQUMsSUFBSSxDQUFDLENBQUMsTUFBTSxFQUFFLEVBQUUsQ0FBQyxNQUFNLENBQUMsRUFBRSxLQUFLLEVBQUUsQ0FLekYsQ0FBQTtBQUViLE1BQU0sbUJBQW1CLEdBQUcsQ0FBQyxDQUFBO0FBRTdCLE1BQU0sb0JBQW9CLEdBQUcsQ0FBQyxLQUFjLEVBQVcsRUFBRSxDQUN2RCxLQUFLLFlBQVkseUNBQWtCLElBQUksaUJBQWlCLENBQUMsSUFBSSxDQUFDLEtBQUssQ0FBQyxPQUFPLENBQUMsQ0FBQTtBQUU5RSxNQUFNLCtCQUFnQyxTQUFRLDBDQUFrQztJQVU5RSxNQUFNLENBQUMsZUFBZSxDQUFDLE9BQWdDO1FBQ3JELElBQUEscUNBQTJCLEVBQUMsT0FBZ0QsQ0FBQyxDQUFBO0lBQy9FLENBQUM7SUFFRCxZQUFZLEVBQUUsTUFBTSxFQUF3QixFQUFFLE9BQXFDO1FBQ2pGLEtBQUssRUFBRSxDQUFBOztRQVRBLHNEQUFjLElBQUksR0FBRyxFQUErRCxFQUFBO1FBQzdGLDZEQUFzRTtRQUM3RCxpREFBUyxJQUFJLEdBQUcsRUFBMkUsRUFBQTtRQVFsRyxJQUFJLENBQUMsT0FBTyxHQUFHLE1BQU0sQ0FBQTtRQUNyQixJQUFJLENBQUMsUUFBUSxHQUFHLElBQUEscUNBQTJCLEVBQUMsT0FBTyxDQUFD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