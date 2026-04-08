// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

/**
 * @title SmartEscrow V4 — Fiat State Machine with Custom Holding Periods
 * @notice Users are identified by UPI IDs. The admin/relay wallet calls all
 *         state-changing functions. The contract holds NO ETH — it is a pure
 *         on-chain state machine. Custom holding periods (6 h – 30 d) with a
 *         platform fee (tracked in rupees) are supported from this version.
 */
contract SmartEscrow {
    enum State { AWAITING_DELIVERY, COMPLETE, DISPUTED, RESOLVED, EXPIRED }

    struct Escrow {
        string  buyerUpi;
        string  sellerUpi;
        uint256 amountRupees;
        uint256 feeRupees;       // platform fee for extended holding (in INR)
        State   state;
        string  description;
        uint256 deadline;        // block.timestamp + durationSeconds
        uint256 durationSeconds; // actual requested holding window
    }

    mapping(uint256 => Escrow) public escrows;
    uint256 public escrowCount;
    address public admin;

    uint256 public totalFiatVolume; // total transaction value processed
    uint256 public totalFeeVolume;  // cumulative platform fees collected

    uint256 public constant MIN_DURATION = 6 hours;
    uint256 public constant MAX_DURATION = 30 days;

    // ─── Events ───────────────────────────────────────────
    event EscrowCreated(
        uint256 indexed escrowId,
        string  buyerUpi,
        string  sellerUpi,
        uint256 amountRupees,
        uint256 feeRupees,
        string  description,
        uint256 deadline,
        uint256 durationSeconds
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

    // ─── Create ───────────────────────────────────────────
    /**
     * @param _buyerUpi       Buyer's UPI ID
     * @param _sellerUpi      Seller's UPI ID
     * @param _amountRupees   Transaction value in INR
     * @param _description    Human-readable description
     * @param _durationSeconds Holding period (6h – 30d). Pass 0 for default 6h.
     * @param _feeRupees      Platform fee in INR (0 for standard 6h plan)
     */
    function createEscrow(
        string  memory _buyerUpi,
        string  memory _sellerUpi,
        uint256 _amountRupees,
        string  memory _description,
        uint256 _durationSeconds,
        uint256 _feeRupees
    ) external onlyAdmin returns (uint256) {
        require(_amountRupees > 0,             "Amount must be > 0");
        require(bytes(_buyerUpi).length  > 0,  "Buyer UPI required");
        require(bytes(_sellerUpi).length > 0,  "Seller UPI required");

        uint256 dur = _durationSeconds > 0 ? _durationSeconds : MIN_DURATION;
        require(dur >= MIN_DURATION, "Minimum 6 hours holding required");
        require(dur <= MAX_DURATION, "Maximum 30 days holding allowed");

        escrowCount++;
        uint256 deadline = block.timestamp + dur;

        totalFiatVolume += _amountRupees;
        if (_feeRupees > 0) totalFeeVolume += _feeRupees;

        escrows[escrowCount] = Escrow({
            buyerUpi:        _buyerUpi,
            sellerUpi:       _sellerUpi,
            amountRupees:    _amountRupees,
            feeRupees:       _feeRupees,
            state:           State.AWAITING_DELIVERY,
            description:     _description,
            deadline:        deadline,
            durationSeconds: dur
        });

        emit EscrowCreated(
            escrowCount,
            _buyerUpi,
            _sellerUpi,
            _amountRupees,
            _feeRupees,
            _description,
            deadline,
            dur
        );
        return escrowCount;
    }

    // ─── State Transitions ────────────────────────────────
    function confirmDelivery(uint256 _escrowId) external onlyAdmin {
        Escrow storage e = escrows[_escrowId];
        require(e.state == State.AWAITING_DELIVERY, "Wrong state");
        e.state = State.COMPLETE;
        emit DeliveryConfirmed(_escrowId);
    }

    function raiseDispute(uint256 _escrowId, string memory _raisedByUpi)
        external onlyAdmin
    {
        Escrow storage e = escrows[_escrowId];
        require(e.state == State.AWAITING_DELIVERY, "Wrong state");
        e.state = State.DISPUTED;
        emit DisputeRaised(_escrowId, _raisedByUpi);
    }

    function resolveDispute(uint256 _escrowId, bool _releaseToBuyer)
        external onlyAdmin
    {
        Escrow storage e = escrows[_escrowId];
        require(e.state == State.DISPUTED, "Not disputed");
        e.state = State.RESOLVED;
        emit DisputeResolved(_escrowId, _releaseToBuyer);
    }

    function claimAfterDeadline(uint256 _escrowId) external {
        Escrow storage e = escrows[_escrowId];
        require(e.state == State.AWAITING_DELIVERY, "Wrong state");
        require(block.timestamp >= e.deadline, "Deadline not reached");
        e.state = State.EXPIRED;
        emit EscrowExpired(_escrowId);
    }

    // ─── Read ─────────────────────────────────────────────
    function getEscrow(uint256 _escrowId)
        external view
        returns (
            string  memory buyerUpi,
            string  memory sellerUpi,
            uint256 amountRupees,
            uint256 state,
            string  memory description,
            uint256 deadline,
            uint256 feeRupees,
            uint256 durationSeconds
        )
    {
        Escrow storage e = escrows[_escrowId];
        return (
            e.buyerUpi,
            e.sellerUpi,
            e.amountRupees,
            uint256(e.state),
            e.description,
            e.deadline,
            e.feeRupees,
            e.durationSeconds
        );
    }
}
