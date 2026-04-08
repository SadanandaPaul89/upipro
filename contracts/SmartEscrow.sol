// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

/**
 * @title SmartEscrow V3 — Fiat (Rupee) State Machine
 * @notice Users are identified by UPI IDs (strings). Only the admin/relay
 *         wallet can call state-changing functions. The contract holds NO ETH.
 *         It purely records Escrow creation and State transitions on-chain.
 */
contract SmartEscrow {
    enum State { AWAITING_DELIVERY, COMPLETE, DISPUTED, RESOLVED, EXPIRED }

    struct Escrow {
        string buyerUpi;
        string sellerUpi;
        uint256 amountRupees;
        State state;
        string description;
        uint256 deadline; // block.timestamp + 6 hours
    }

    mapping(uint256 => Escrow) public escrows;
    uint256 public escrowCount;
    address public admin;
    uint256 public totalFiatVolume; // Tracks total value processed

    uint256 public constant CLAIM_WINDOW = 6 hours;

    // ─── Events ───
    event EscrowCreated(
        uint256 indexed escrowId,
        string buyerUpi,
        string sellerUpi,
        uint256 amountRupees,
        string description,
        uint256 deadline
    );
    event DeliveryConfirmed(uint256 indexed escrowId);
    event DisputeRaised(uint256 indexed escrowId, string raisedByUpi);
    event DisputeResolved(uint256 indexed escrowId, bool releasedToBuyer);
    event EscrowExpired(uint256 indexed escrowId);

    modifier onlyAdmin() {
        require(msg.sender == admin, "Only admin");
        _;
    }

    constructor() {
        admin = msg.sender;
    }

    /**
     * @notice Create an escrow on behalf of a buyer (identified by UPI ID).
     * @param _buyerUpi  Buyer's UPI ID (e.g., "buyer@paytm")
     * @param _sellerUpi Seller's UPI ID (e.g., "seller@gpay")
     * @param _amountRupees The amount in Fiat (INR)
     * @param _description Human-readable description of the transaction
     */
    function createEscrow(
        string memory _buyerUpi,
        string memory _sellerUpi,
        uint256 _amountRupees,
        string memory _description
    ) external onlyAdmin returns (uint256) {
        require(_amountRupees > 0, "Amount must be greater than 0");
        require(bytes(_buyerUpi).length > 0, "Buyer UPI required");
        require(bytes(_sellerUpi).length > 0, "Seller UPI required");

        escrowCount++;
        uint256 deadline = block.timestamp + CLAIM_WINDOW;
        totalFiatVolume += _amountRupees;

        escrows[escrowCount] = Escrow({
            buyerUpi: _buyerUpi,
            sellerUpi: _sellerUpi,
            amountRupees: _amountRupees,
            state: State.AWAITING_DELIVERY,
            description: _description,
            deadline: deadline
        });

        emit EscrowCreated(
            escrowCount,
            _buyerUpi,
            _sellerUpi,
            _amountRupees,
            _description,
            deadline
        );
        return escrowCount;
    }

    /**
     * @notice Buyer confirms delivery. State marked COMPLETE.
     */
    function confirmDelivery(uint256 _escrowId) external onlyAdmin {
        Escrow storage e = escrows[_escrowId];
        require(e.state == State.AWAITING_DELIVERY, "Wrong state");
        e.state = State.COMPLETE;
        emit DeliveryConfirmed(_escrowId);
    }

    /**
     * @notice Raise a dispute on an escrow.
     */
    function raiseDispute(uint256 _escrowId, string memory _raisedByUpi)
        external
        onlyAdmin
    {
        Escrow storage e = escrows[_escrowId];
        require(e.state == State.AWAITING_DELIVERY, "Wrong state");
        e.state = State.DISPUTED;
        emit DisputeRaised(_escrowId, _raisedByUpi);
    }

    /**
     * @notice Admin resolves a dispute.
     */
    function resolveDispute(uint256 _escrowId, bool _releaseToBuyer)
        external
        onlyAdmin
    {
        Escrow storage e = escrows[_escrowId];
        require(e.state == State.DISPUTED, "Not disputed");
        e.state = State.RESOLVED;
        emit DisputeResolved(_escrowId, _releaseToBuyer);
    }

    /**
     * @notice Claim escrow after 6-hour deadline. State marked EXPIRED.
     */
    function claimAfterDeadline(uint256 _escrowId) external {
        Escrow storage e = escrows[_escrowId];
        require(e.state == State.AWAITING_DELIVERY, "Wrong state");
        require(block.timestamp >= e.deadline, "Deadline not reached");

        e.state = State.EXPIRED;
        emit EscrowExpired(_escrowId);
    }

    /**
     * @notice Read escrow details.
     */
    function getEscrow(uint256 _escrowId)
        external
        view
        returns (
            string memory buyerUpi,
            string memory sellerUpi,
            uint256 amountRupees,
            uint256 state,
            string memory description,
            uint256 deadline
        )
    {
        Escrow storage e = escrows[_escrowId];
        return (
            e.buyerUpi,
            e.sellerUpi,
            e.amountRupees,
            uint256(e.state),
            e.description,
            e.deadline
        );
    }
}
